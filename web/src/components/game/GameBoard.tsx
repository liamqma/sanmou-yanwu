import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Button, Alert, CircularProgress, Typography, Snackbar } from "@mui/material";
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import StarIcon from '@mui/icons-material/Star';
import { useGame } from "../../context/GameContext";
import { api } from "../../services/api";
import { LineupSuperseded } from "../../services/lineupClient";
import { getRoundType, getItemsPerSet, TOTAL_ROUNDS } from "../../services/gameLogic";
import RoundInfo from "./RoundInfo";
import CurrentTeam from "./CurrentTeam";
import AnalysisGrid from "./AnalysisGrid";
import TeamBuilder, { RosterDragSource, RosterDropZone, TeamBuilderDndProvider } from "./TeamBuilder";
import RoundShareDialog from "./RoundShareDialog";
import ResponsiveDisclosure from "../common/ResponsiveDisclosure";
import { copyImageToClipboard } from "../../utils/clipboard";
import { renderRoundShareImage } from "../../utils/roundShareImage";
import type { GameState, Recommendation, RoundType, SetName } from "../../types/game";

const SET_NAMES: SetName[] = ["set1", "set2", "set3"];
import { useTeamBuilder } from "../../hooks/useTeamBuilder";
import { defaultSkill } from "../../data";
import { recordRoundTelemetry } from "../../services/telemetry";
import { preloadTelemetryData } from "../../services/telemetryData";

interface QualificationInterstitialProps {
  roundNumber: 7 | 9;
  onContinue: () => void;
  children: ReactNode;
}

interface SharePreview {
  blob: Blob;
  file: File | null;
  url: string;
  downloadFilename: string;
  nativeShareTitle: string;
}

interface GameBoardShellProps {
  children: ReactNode;
  snackbarMessage: string | null;
  shareError: string | null;
  sharePreview: SharePreview | null;
  canNativeShare: boolean;
  onSnackbarClose: () => void;
  onShareErrorClose: () => void;
  onCloseSharePreview: () => void;
  onDownloadShareImage: () => void;
  onNativeShare: () => void;
}

const canShareFile = (file: File | null): boolean => {
  if (
    !file ||
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
};

const GameBoardShell = ({
  children,
  snackbarMessage,
  shareError,
  sharePreview,
  canNativeShare,
  onSnackbarClose,
  onShareErrorClose,
  onCloseSharePreview,
  onDownloadShareImage,
  onNativeShare,
}: GameBoardShellProps) => (
  <>
    {children}
    <Snackbar
      open={Boolean(snackbarMessage)}
      autoHideDuration={2000}
      onClose={onSnackbarClose}
      message={snackbarMessage}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    />
    <Snackbar
      open={Boolean(shareError)}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
    >
      <Alert severity="error" onClose={onShareErrorClose} sx={{ width: '100%' }}>
        {shareError}
      </Alert>
    </Snackbar>
    <RoundShareDialog
      open={sharePreview !== null}
      previewUrl={sharePreview?.url ?? null}
      canNativeShare={canNativeShare}
      onClose={onCloseSharePreview}
      onDownload={onDownloadShareImage}
      onNativeShare={onNativeShare}
    />
  </>
);

const QualificationInterstitial = ({
  roundNumber,
  onContinue,
  children,
}: QualificationInterstitialProps) => (
  <Box>
    <RoundInfo roundNumber={roundNumber} />
    <Box
      sx={{
        mb: 1.5,
        p: { xs: 1.5, sm: 2 },
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        alignItems: { xs: "stretch", md: "center" },
        justifyContent: "space-between",
        gap: 1.5,
        border: "1.5px solid",
        borderColor: "error.main",
        borderRadius: "12px",
        bgcolor: "background.paper",
      }}
    >
      <Box>
        <Typography component="h2" variant="h2">整军再战</Typography>
        <Typography variant="body2" color="text.secondary">
          请先在游戏中打完州内小组赛，获胜后再继续
        </Typography>
      </Box>
      <Button
        variant="contained"
        color="error"
        size="large"
        startIcon={<EmojiEventsIcon />}
        sx={{ flexShrink: 0 }}
        onClick={onContinue}
      >
        我已获胜，进入第 {roundNumber} 轮
      </Button>
    </Box>
    {children}
  </Box>
);

/**
 * Main game board component - manages game flow
 */
const GameBoard = () => {
  const { state, dispatch } = useGame();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareImageBusy, setShareImageBusy] = useState(false);
  const [sharePreview, setSharePreview] = useState<SharePreview | null>(null);
  const sharePreviewUrlRef = useRef<string | null>(null);
  const shareExportSequenceRef = useRef(0);
  const mountedRef = useRef(false);
  /** Set once a round has been confirmed here, so the next one opens ready for typing. */
  const continuedRef = useRef(false);

  const {
    gameState,
    currentRoundInputs,
    selectedOptionIndex,
    currentRecommendation,
    rosterRevision,
    recommendationRosterRevision,
    availableHeroes,
    heroMetadata,
    skillMetadata,
    regularSkills,
    orangeRegularSkills,
  } = state;
  const recommendationRequestSequenceRef = useRef(0);
  const pendingRecommendationRequestRef = useRef<{
    id: number;
    rosterRevision: number;
    offer: string;
    result: Promise<Recommendation>;
  } | null>(null);
  const latestRosterRevisionRef = useRef(rosterRevision);
  latestRosterRevisionRef.current = rosterRevision;

  const poolHeroes = [
    ...(gameState?.current_heroes ?? []),
    ...(gameState?.support_hero ? [gameState.support_hero] : []),
  ];
  const poolSkills = [...(gameState?.current_skills ?? []), ...(gameState?.support_skills ?? [])];
  const teamBuilder = useTeamBuilder(poolHeroes, poolSkills);

  const cancelRecommendationRequest = useCallback((requestId: number) => {
    if (pendingRecommendationRequestRef.current?.id !== requestId) return;
    pendingRecommendationRequestRef.current = null;
    setLoading(false);
  }, []);

  const requestRecommendation = useCallback(({
    mode,
    roundType,
    availableSets,
    requestGameState,
    requestRosterRevision,
  }: {
    mode: 'manual' | 'rescore';
    roundType: RoundType;
    availableSets: string[][];
    requestGameState: GameState;
    requestRosterRevision: number;
  }): number => {
    const requestId = ++recommendationRequestSequenceRef.current;
    const result = Promise.resolve().then(() =>
      api.getRecommendation(roundType, availableSets, requestGameState, (done) => {
        if (pendingRecommendationRequestRef.current?.id === requestId) setProgress(done);
      })
    );
    pendingRecommendationRequestRef.current = {
      id: requestId,
      rosterRevision: requestRosterRevision,
      offer: JSON.stringify(availableSets),
      result,
    };
    setLoading(true);
    setProgress(0);
    setError(null);

    const takeCurrentRequest = (): boolean => {
      const pendingRequest = pendingRecommendationRequestRef.current;
      if (
        pendingRequest?.id !== requestId ||
        pendingRequest.rosterRevision !== requestRosterRevision ||
        latestRosterRevisionRef.current !== requestRosterRevision
      ) {
        return false;
      }
      pendingRecommendationRequestRef.current = null;
      return true;
    };

    void result
      .then((recommendation) => {
        if (!takeCurrentRequest()) return;
        dispatch({
          type: mode === 'rescore' ? 'RESCORE_RECOMMENDATION' : 'SET_RECOMMENDATION',
          recommendation,
          rosterRevision: requestRosterRevision,
        });
        setLoading(false);
      })
      .catch((requestError: Error) => {
        if (!takeCurrentRequest()) return;
        setLoading(false);
        if (requestError instanceof LineupSuperseded) return;
        setError(
          `${mode === 'rescore' ? '重新计算失败' : '获取推荐失败'}：${requestError.message}`
        );
        console.error(requestError);
      });

    return requestId;
  }, [dispatch]);

  useEffect(() => () => {
    pendingRecommendationRequestRef.current = null;
  }, []);

  // The player-choice probabilities need this file by the time the first analysis ends.
  useEffect(preloadTelemetryData, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      shareExportSequenceRef.current += 1;
      if (sharePreviewUrlRef.current) {
        URL.revokeObjectURL(sharePreviewUrlRef.current);
        sharePreviewUrlRef.current = null;
      }
    };
  }, []);

  const recommendationIsCurrent =
    currentRecommendation !== null &&
    recommendationRosterRevision === rosterRevision;
  const hasRecommendation = currentRecommendation !== null;
  const offering =
    gameState !== null &&
    gameState.round_number <= TOTAL_ROUNDS &&
    !(gameState.round_number === 7 && !gameState.round7_interstitial_dismissed) &&
    !(gameState.round_number === 9 && !gameState.round9_interstitial_dismissed);

  useEffect(() => {
    if (gameState && offering && !recommendationIsCurrent) {
      const requiredItems = getItemsPerSet(gameState.round_number);
      const availableSets = [
        currentRoundInputs.set1 || [],
        currentRoundInputs.set2 || [],
        currentRoundInputs.set3 || [],
      ];
      if (availableSets.every((set) => set.length === requiredItems)) {
        const pending = pendingRecommendationRequestRef.current;
        if (
          pending?.rosterRevision !== rosterRevision ||
          pending.offer !== JSON.stringify(availableSets)
        ) {
          requestRecommendation({
            // A new offer clears the selection; a changed pool keeps it.
            mode: hasRecommendation ? 'rescore' : 'manual',
            roundType: getRoundType(gameState.round_number),
            availableSets,
            requestGameState: gameState,
            requestRosterRevision: rosterRevision,
          });
        }
        return;
      }
    }

    const pendingRequest = pendingRecommendationRequestRef.current;
    if (pendingRequest) cancelRecommendationRequest(pendingRequest.id);
  }, [
    cancelRecommendationRequest,
    currentRoundInputs,
    gameState,
    hasRecommendation,
    offering,
    recommendationIsCurrent,
    requestRecommendation,
    rosterRevision,
  ]);

  if (!gameState) {
    return null;
  }

  const roundNumber = gameState.round_number;
  const supportHero = gameState.support_hero || null;
  const supportSkillsList = gameState.support_skills || [];
  const supportItems = new Set([...(supportHero ? [supportHero] : []), ...supportSkillsList]);

  const rosterDragProps = {
    allocatedHeroes: teamBuilder.placed.heroes,
    allocatedSkills: teamBuilder.placed.skills,
    // Support cards keep their remove button, which cannot sit inside a drag
    // handle; they are placed with the slot picker instead.
    wrapCard: (kind: 'hero' | 'skill', item: string, card: ReactNode) =>
      supportItems.has(item) ? (
        card
      ) : (
        <RosterDragSource kind={kind} name={item}>
          {card}
        </RosterDragSource>
      ),
  };

  const teamBuilderPanel = (
    <TeamBuilder
      layout={teamBuilder.layout}
      evaluation={teamBuilder.evaluation}
      mode={teamBuilder.mode}
      allocating={teamBuilder.allocating}
      progress={teamBuilder.progress}
      error={teamBuilder.error}
      onRetry={teamBuilder.retry}
      heroes={poolHeroes}
      skills={poolSkills}
      placed={teamBuilder.placed}
      supportItems={supportItems}
      defaultSkill={defaultSkill}
      onMove={teamBuilder.move}
      onRestoreAuto={teamBuilder.restoreAuto}
      onFillRemaining={teamBuilder.fillRemaining}
    />
  );

  const handleUpdateTeam = (heroes: string[], skills: string[]) => {
    dispatch({ type: "UPDATE_TEAM", heroes, skills });
  };

  const closeSharePreview = () => {
    if (sharePreviewUrlRef.current) {
      URL.revokeObjectURL(sharePreviewUrlRef.current);
      sharePreviewUrlRef.current = null;
    }
    setSharePreview(null);
  };

  const openSharePreview = (
    blob: Blob,
    metadata: {
      downloadFilename: string;
      nativeShareTitle: string;
    },
    exportId: number
  ) => {
    if (!mountedRef.current || shareExportSequenceRef.current !== exportId) return;

    const url = URL.createObjectURL(blob);
    if (!mountedRef.current || shareExportSequenceRef.current !== exportId) {
      URL.revokeObjectURL(url);
      return;
    }

    if (sharePreviewUrlRef.current) {
      URL.revokeObjectURL(sharePreviewUrlRef.current);
    }
    sharePreviewUrlRef.current = url;
    let file: File | null = null;
    try {
      file = new File([blob], metadata.downloadFilename, {
        type: 'image/png',
      });
    } catch {
      // Older embedded browsers can still preview and download the Blob.
    }
    setSharePreview({ blob, file, url, ...metadata });
  };

  const canNativeShare = canShareFile(sharePreview?.file ?? null);

  const handleNativeShare = async () => {
    if (
      !sharePreview?.file ||
      typeof navigator === 'undefined' ||
      typeof navigator.share !== 'function'
    ) return;
    setShareError(null);
    try {
      await navigator.share({
        files: [sharePreview.file],
        title: sharePreview.nativeShareTitle,
      });
    } catch (nativeShareError) {
      if ((nativeShareError as DOMException).name !== 'AbortError') {
        setShareError('分享图片失败：' + (nativeShareError as Error).message);
      }
    }
  };

  const handleDownloadShareImage = () => {
    if (!sharePreview) return;
    const link = document.createElement('a');
    link.href = sharePreview.url;
    link.download = sharePreview.downloadFilename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const shellProps: Omit<GameBoardShellProps, 'children'> = {
    snackbarMessage,
    shareError,
    sharePreview,
    canNativeShare,
    onSnackbarClose: () => setSnackbarMessage(null),
    onShareErrorClose: () => setShareError(null),
    onCloseSharePreview: closeSharePreview,
    onDownloadShareImage: handleDownloadShareImage,
    onNativeShare: handleNativeShare,
  };

  const qualificationRound =
    roundNumber === 7 && !gameState.round7_interstitial_dismissed
      ? 7
      : roundNumber === 9 && !gameState.round9_interstitial_dismissed
        ? 9
        : null;

  if (qualificationRound) {
    return (
      <GameBoardShell {...shellProps}>
        <QualificationInterstitial
          roundNumber={qualificationRound}
          onContinue={() =>
            dispatch({
              type: "DISMISS_ROUND_INTERSTITIAL",
              roundNumber: qualificationRound,
            })
          }
        >
          <TeamBuilderDndProvider onMove={teamBuilder.move}>
            {teamBuilderPanel}
            <RosterDropZone>
              <CurrentTeam
                heroes={gameState.current_heroes}
                skills={gameState.current_skills}
                availableHeroes={availableHeroes}
                heroMetadata={heroMetadata}
                skillMetadata={skillMetadata}
                availableSkills={regularSkills}
                onUpdateTeam={handleUpdateTeam}
                editable={true}
                supportHero={supportHero}
                supportSkills={supportSkillsList}
                {...rosterDragProps}
              />
            </RosterDropZone>
          </TeamBuilderDndProvider>
        </QualificationInterstitial>
      </GameBoardShell>
    );
  }

  // Check if game is complete
  if (roundNumber > TOTAL_ROUNDS) {
    return (
      <GameBoardShell {...shellProps}>
        <Box sx={{ maxWidth: 900, mx: "auto" }}>
          <Alert severity="success" sx={{ mb: 1.5 }}>
            <Typography component="h1" variant="h1" gutterBottom>
              对局完成
            </Typography>
            <Typography variant="body2">
              你已完成全部 {TOTAL_ROUNDS} 轮。可查看最终队伍配置。
            </Typography>
            <Typography component="p" sx={{ mt: 0.5, fontWeight: 800, color: "success.dark" }}>
              祝你夺冠 🏆
            </Typography>
          </Alert>

          <TeamBuilderDndProvider onMove={teamBuilder.move}>
            {teamBuilderPanel}
            <RosterDropZone>
              <CurrentTeam
                heroes={gameState.current_heroes}
                skills={gameState.current_skills}
                editable={false}
                supportHero={supportHero}
                supportSkills={supportSkillsList}
                {...rosterDragProps}
              />
            </RosterDropZone>
          </TeamBuilderDndProvider>

          <Button variant="outlined" fullWidth onClick={() => dispatch({ type: "RESET_GAME" })}>
            开始新对局
          </Button>
        </Box>
      </GameBoardShell>
    );
  }

  const roundType = getRoundType(roundNumber);
  const itemsPerSet = getItemsPerSet(roundNumber);

  // Filter out already-selected heroes/skills (including support) from the available items
  const selectedHeroes = new Set([...(gameState.current_heroes || []), ...(supportHero ? [supportHero] : [])]);
  const selectedSkills = new Set([...(gameState.current_skills || []), ...supportSkillsList]);

  let availableItems: string[];
  if (roundType === "hero") {
    // Only show heroes not already selected
    availableItems = availableHeroes.filter(h => !selectedHeroes.has(h));
  } else {
    // During rounds, only show orange regular skills (no hero skills, no purple), exclude already-selected
    availableItems = orangeRegularSkills.filter(s => !selectedSkills.has(s));
  }

  const handleUpdateSet = (setName: SetName, items: string[]) => {
    dispatch({ type: "UPDATE_ROUND_INPUT", setName, items });
  };

  const handleGetRecommendation = () => {
    const availableSets = [
      currentRoundInputs.set1 || [],
      currentRoundInputs.set2 || [],
      currentRoundInputs.set3 || [],
    ];

    if (!availableSets.every((set) => set.length === itemsPerSet)) {
      setError(`三组选项每组必须恰好有 ${itemsPerSet} 项`);
      return;
    }

    requestRecommendation({
      mode: 'manual',
      roundType,
      availableSets,
      requestGameState: gameState,
      requestRosterRevision: rosterRevision,
    });
  };

  const handleSelectOption = (index: number) => {
    dispatch({ type: "SELECT_OPTION", index });
  };

  const handleRecordChoice = () => {
    if (selectedOptionIndex === null) {
      setError("请先选择一组选项");
      return;
    }
    if (!recommendationIsCurrent) {
      setError("阵容评分正在更新，请稍候");
      return;
    }

    const setName = `set${selectedOptionIndex + 1}` as SetName;
    const chosenSet = currentRoundInputs[setName];

    if (!chosenSet || chosenSet.length !== itemsPerSet) {
      setError("选择无效");
      return;
    }

    if (currentRecommendation) {
      recordRoundTelemetry({
        roundNumber,
        roundType,
        modelVersion: currentRecommendation.model_version,
        poolBefore: {
          heroes: [...(gameState.current_heroes || [])],
          skills: [...(gameState.current_skills || [])],
          ...(supportHero ? { heroSupport: supportHero } : {}),
          ...(supportSkillsList.length ? { skillsSupport: supportSkillsList } : {}),
        },
        offeredSets: [
          [...(currentRoundInputs.set1 || [])],
          [...(currentRoundInputs.set2 || [])],
          [...(currentRoundInputs.set3 || [])],
        ],
        scores: [0, 1, 2].map(
          (index) =>
            currentRecommendation.analysis.find((option) => option.set_index === index)?.score ?? NaN
        ),
        recommendedIndex: currentRecommendation.recommended_set_index,
        chosenIndex: selectedOptionIndex,
        preferenceModelVersion: currentRecommendation.preference?.version ?? null,
        preferenceProbabilities: currentRecommendation.preference?.probabilities ?? null,
      });
    }

    continuedRef.current = true;
    dispatch({
      type: "RECORD_CHOICE",
      roundType,
      chosenSet,
      setIndex: selectedOptionIndex,
    });

    setError(null);
  };

  const handleCopyRoundImage = async () => {
    const exportId = ++shareExportSequenceRef.current;
    setShareImageBusy(true);
    setError(null);
    setShareError(null);
    const shareMetadata = {
      downloadFilename: `sanmou-round-${roundNumber}.png`,
      nativeShareTitle: `三谋演武第 ${roundNumber} 轮`,
    };
    const shareTeams = teamBuilder.layout.map((slots, index) => ({
      slots,
      strength: teamBuilder.evaluation.strengths[index],
    }));
    const availableSets: [string[], string[], string[]] = [
      [...(currentRoundInputs.set1 || [])],
      [...(currentRoundInputs.set2 || [])],
      [...(currentRoundInputs.set3 || [])],
    ];
    const isValidSetIndex = (value: unknown): value is number =>
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < availableSets.length;

    try {
      const pngPromise = (async () => {
        let recommendedSetIndex: unknown = recommendationIsCurrent
          ? currentRecommendation?.recommended_set_index
          : undefined;
        if (!isValidSetIndex(recommendedSetIndex)) {
          // A second request would replace the analysis already running.
          const running = pendingRecommendationRequestRef.current?.result;
          recommendedSetIndex = (
            await (running ?? api.getRecommendation(roundType, availableSets, gameState))
          ).recommended_set_index;
        }
        if (!isValidSetIndex(recommendedSetIndex)) {
          throw new Error('AI 推荐组无效');
        }
        if (!mountedRef.current || shareExportSequenceRef.current !== exportId) {
          throw new Error('分享图片生成已取消');
        }

        return renderRoundShareImage({
          roundNumber,
          roundType,
          season: state.selectedSeason,
          sets: availableSets,
          recommendedSetIndex,
          teams: shareTeams,
          unallocatedHeroes: poolHeroes.filter((hero) => !teamBuilder.placed.heroes.has(hero)),
          unallocatedSkills: poolSkills.filter((skill) => !teamBuilder.placed.skills.has(skill)),
          supportHero,
          supportSkills: [...supportSkillsList],
        });
      })();
      const copied = await copyImageToClipboard(pngPromise);
      if (copied) {
        if (!mountedRef.current || shareExportSequenceRef.current !== exportId) return;
        setSnackbarMessage('图片已复制，可粘贴到微信');
      } else {
        const blob = await pngPromise;
        openSharePreview(blob, shareMetadata, exportId);
      }
    } catch (shareImageError) {
      if (!mountedRef.current || shareExportSequenceRef.current !== exportId) return;
      setShareError('生成分享图片失败：' + (shareImageError as Error).message);
      console.error(shareImageError);
    } finally {
      if (mountedRef.current && shareExportSequenceRef.current === exportId) {
        setShareImageBusy(false);
      }
    }
  };

  const allSetsComplete =
    currentRoundInputs.set1?.length === itemsPerSet &&
    currentRoundInputs.set2?.length === itemsPerSet &&
    currentRoundInputs.set3?.length === itemsPerSet;

  const missing =
    3 * itemsPerSet -
    SET_NAMES.reduce((count, name) => count + (currentRoundInputs[name]?.length ?? 0), 0);

  return (
    <GameBoardShell {...shellProps}>
      <RoundInfo roundNumber={roundNumber} />

      <TeamBuilderDndProvider onMove={teamBuilder.move}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1.2fr) minmax(0, 1fr)' },
            // Phones read down the page; wide screens keep the teams beside the offer.
            gridTemplateAreas: { xs: '"offer" "teams" "roster"', lg: '"offer teams" "roster teams"' },
            columnGap: 2.5,
            rowGap: 1.5,
            alignItems: 'start',
          }}
        >
          <Box sx={{ gridArea: 'offer', minWidth: 0 }}>
            {error && (
              <Alert severity="error" sx={{ mb: 1 }} onClose={() => setError(null)}>
                {error}
              </Alert>
            )}

            <AnalysisGrid
              key={roundNumber}
              sets={currentRoundInputs}
              analysis={currentRecommendation?.analysis}
              unknown={currentRecommendation?.unknown}
              preference={currentRecommendation?.preference}
              selectedIndex={selectedOptionIndex}
              recommendedIndex={currentRecommendation?.recommended_set_index}
              onSelectSet={handleSelectOption}
              roundType={roundType}
              availableItems={availableItems}
              onUpdateSet={handleUpdateSet}
              itemsPerSet={itemsPerSet}
              focusSearch={continuedRef.current}
              actions={
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleCopyRoundImage}
                  disabled={!allSetsComplete || shareImageBusy}
                  startIcon={
                    shareImageBusy ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <ForumOutlinedIcon fontSize="small" />
                    )
                  }
                  sx={{
                    minHeight: 36,
                    minWidth: 0,
                    // Phones show the icon alone; the name stays for assistive tech.
                    fontSize: { xs: 0, sm: 14 },
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 1 }, ml: { xs: 0, sm: -0.5 } },
                    color: '#067A3D',
                    borderColor: '#067A3D',
                    '&:hover': {
                      color: '#046B35',
                      borderColor: '#046B35',
                      backgroundColor: 'rgba(7, 193, 96, 0.08)',
                    },
                  }}
                >
                  复制给微信好友
                </Button>
              }
            />

            <Box
              data-testid="round-confirm-bar"
              sx={{
                position: 'sticky',
                bottom: 0,
                zIndex: 5,
                mt: 1,
                mx: { xs: -1.5, sm: 0 },
                px: { xs: 1.5, sm: 0 },
                py: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                bgcolor: 'background.default',
                borderTop: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 14, fontWeight: 700 }}>
                {loading ? (
                  <>
                    <CircularProgress size={16} />
                    <span role="status">分析中 {Math.round(progress * 100)}%</span>
                  </>
                ) : currentRecommendation ? (
                  <>
                    <StarIcon fontSize="small" color="error" />
                    <span>推荐：第 {currentRecommendation.recommended_set_index + 1} 组</span>
                  </>
                ) : missing > 0 ? (
                  <Typography component="span" variant="body2" color="text.secondary">
                    还差 {missing} 张，录完自动分析
                  </Typography>
                ) : (
                  <Button size="small" onClick={handleGetRecommendation}>
                    重新分析
                  </Button>
                )}
              </Box>
              <Button
                variant="contained"
                color="success"
                size="large"
                onClick={handleRecordChoice}
                disabled={selectedOptionIndex === null || !recommendationIsCurrent || loading}
                sx={{ flex: 'none', px: { xs: 1.5, sm: 3 } }}
              >
                确认选择并进入下一轮
              </Button>
            </Box>
          </Box>

          <Box sx={{ gridArea: 'teams', minWidth: 0, position: { lg: 'sticky' }, top: { lg: 16 } }}>
            {teamBuilderPanel}
          </Box>

          <Box component="aside" aria-label="当前阵容与仓库" sx={{ gridArea: 'roster', minWidth: 0 }}>
            <ResponsiveDisclosure label="当前阵容与仓库">
              <RosterDropZone>
                <CurrentTeam
                  heroes={gameState.current_heroes}
                  skills={gameState.current_skills}
                  availableHeroes={availableHeroes}
                  heroMetadata={heroMetadata}
                  skillMetadata={skillMetadata}
                  availableSkills={regularSkills}
                  onUpdateTeam={handleUpdateTeam}
                  supportHero={supportHero}
                  supportSkills={supportSkillsList}
                  {...rosterDragProps}
                />
              </RosterDropZone>
            </ResponsiveDisclosure>
          </Box>
        </Box>
      </TeamBuilderDndProvider>
    </GameBoardShell>
  );
};

export default GameBoard;
