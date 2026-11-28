import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Typography, Box, Button, ButtonBase, Alert, Dialog, DialogTitle, DialogContent, DialogActions, Chip, LinearProgress } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CardList from '../common/CardList';
import CardSearch from '../common/CardSearch';
import { LineupSuperseded, runLineup } from '../../services/lineupClient';
import type { SupportRanking } from '../../services/lineupProtocol';
import type { CardKind } from '../../services/lineupSearch';
import { useGame } from '../../context/GameContext';
import type { HeroMeta, SkillMeta } from '../../types/game';
import { teamBuilderInteractionPolicy } from '../../theme/teamBuilderInteractions';

const EMPTY_SUPPORT_SKILLS: string[] = [];
const SUPPORT_LIST_LENGTH = 10;
const signed = (value: number): string => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;

/** A running or finished support recommendation. */
interface SupportRequest {
  progress: number;
  result: SupportRanking | null;
  error: string | null;
}

const SupportProgress = ({ request, label }: { request: SupportRequest; label: string }) =>
  request.error ? (
    <Alert severity="error">推荐失败：{request.error}</Alert>
  ) : (
    <Box role="status" sx={{ py: 1 }}>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        正在逐个比较{label}… {Math.round(request.progress * 100)}%
      </Typography>
      <LinearProgress variant="determinate" value={request.progress * 100} />
    </Box>
  );

interface CurrentTeamProps {
  heroes: string[];
  skills: string[];
  availableHeroes?: string[];
  heroMetadata?: Record<string, HeroMeta> | null;
  skillMetadata?: Record<string, SkillMeta> | null;
  availableSkills?: string[];
  onUpdateTeam?: (heroes: string[], skills: string[]) => void;
  editable?: boolean;
  supportHero?: string | null;
  supportSkills?: string[];
  /** Items placed in the team builder; shown greyed out. */
  allocatedHeroes?: ReadonlySet<string>;
  allocatedSkills?: ReadonlySet<string>;
  /** Wraps each roster card, e.g. to drag it into the team builder. */
  wrapCard?: (kind: 'hero' | 'skill', item: string, card: ReactNode) => ReactNode;
}

/**
 * Display current team members (heroes and skills) with manual edit capability
 */
const CurrentTeam = ({ heroes, skills, availableHeroes, heroMetadata = null, skillMetadata = null, availableSkills, onUpdateTeam, editable = true, supportHero = null, supportSkills = EMPTY_SUPPORT_SKILLS, allocatedHeroes, allocatedSkills, wrapCard }: CurrentTeamProps) => {
  // Support-team actions dispatch straight to the shared game state instead of
  // requiring every parent to thread `dispatch` down as a prop.
  const { state, dispatch } = useGame();
  const { selectedSeason } = state;
  const seasonHeroMetadata = heroMetadata ?? state.heroMetadata;
  const seasonSkillMetadata = skillMetadata ?? state.skillMetadata;
  const [editMode, setEditMode] = useState(false);
  const [editedHeroes, setEditedHeroes] = useState<string[]>(heroes);
  const [editedSkills, setEditedSkills] = useState<string[]>(skills);
  const [heroRecDialog, setHeroRecDialog] = useState(false);
  const [skillRecDialog, setSkillRecDialog] = useState(false);
  const [heroRec, setHeroRec] = useState<SupportRequest | null>(null);
  const [skillRec, setSkillRec] = useState<SupportRequest | null>(null);
  const [selectedRecHero, setSelectedRecHero] = useState<string | null>(null);
  const [selectedRecSkills, setSelectedRecSkills] = useState<string[]>([]);
  const supportRequestRef = useRef(0);
  useEffect(
    () => () => {
      supportRequestRef.current++;
    },
    []
  );

  const normalizedSupportSkills = useMemo(
    () => [...new Set(supportSkills || [])].slice(0, 2),
    [supportSkills],
  );
  const openSupportSkillSlots = 2 - normalizedSupportSkills.length;
  const activeOfferItems = useMemo(
    () => new Set(Object.values(state.currentRoundInputs ?? {}).flat()),
    [state.currentRoundInputs],
  );
  // Intentionally shared by roster additions, support recommendations,
  // and manual support search.
  const supportAvailableHeroes = useMemo(
    () => (availableHeroes || []).filter((hero) => {
      const season = seasonHeroMetadata[hero]?.season;
      return (
        !activeOfferItems.has(hero) &&
        (selectedSeason === null || selectedSeason >= 4 || season === undefined || season <= selectedSeason)
      );
    }),
    [activeOfferItems, availableHeroes, seasonHeroMetadata, selectedSeason],
  );
  const supportAvailableSkills = useMemo(
    () => (availableSkills || []).filter((skill) => {
      const season = seasonSkillMetadata[skill]?.season;
      return (
        !activeOfferItems.has(skill) &&
        (selectedSeason === null || season === undefined || season <= selectedSeason)
      );
    }),
    [activeOfferItems, availableSkills, seasonSkillMetadata, selectedSeason],
  );

  const allHeroesForSupport = useMemo(
    () => [...heroes, ...(supportHero ? [supportHero] : [])],
    [heroes, supportHero],
  );
  const allSkillsForSupport = useMemo(
    () => [...skills, ...normalizedSupportSkills],
    [skills, normalizedSupportSkills],
  );

  const unchosenSupportHeroes = useMemo(
    () => supportAvailableHeroes.filter((hero) => !allHeroesForSupport.includes(hero)),
    [allHeroesForSupport, supportAvailableHeroes],
  );
  const unchosenSupportSkills = useMemo(
    () => supportAvailableSkills.filter((skill) => !allSkillsForSupport.includes(skill)),
    [allSkillsForSupport, supportAvailableSkills],
  );

  
  const handleEditToggle = () => {
    if (editMode) {
      // Save changes
      onUpdateTeam?.(editedHeroes, editedSkills);
      setEditMode(false);
    } else {
      // Enter edit mode, reset to current values
      setEditedHeroes([...heroes]);
      setEditedSkills([...skills]);
      setEditMode(true);
    }
  };
  
  const handleCancelEdit = () => {
    setEditedHeroes([...heroes]);
    setEditedSkills([...skills]);
    setEditMode(false);
  };
  
  const handleAddHero = (hero: string) => {
    if (
      !activeOfferItems.has(hero) &&
      hero !== supportHero &&
      !editedHeroes.includes(hero)
    ) {
      setEditedHeroes([...editedHeroes, hero]);
    }
  };

  const handleRemoveHero = (hero: string) => {
    setEditedHeroes(editedHeroes.filter(h => h !== hero));
  };

  const handleAddSkill = (skill: string) => {
    if (
      !activeOfferItems.has(skill) &&
      !normalizedSupportSkills.includes(skill) &&
      !editedSkills.includes(skill)
    ) {
      setEditedSkills([...editedSkills, skill]);
    }
  };

  const handleRemoveSkill = (skill: string) => {
    setEditedSkills(editedSkills.filter(s => s !== skill));
  };

  /** Rank the candidates in the worker; only the latest request reports back. */
  const requestSupport = (
    kind: CardKind,
    count: number,
    candidates: string[],
    update: (request: SupportRequest) => void,
    done: (recommended: string[]) => void
  ) => {
    const requestId = ++supportRequestRef.current;
    const current = () => requestId === supportRequestRef.current;
    update({ progress: 0, result: null, error: null });
    runLineup(
      'support',
      { heroes: allHeroesForSupport, skills: allSkillsForSupport, kind, count, candidates },
      (progress) => current() && update({ progress, result: null, error: null })
    ).then(
      (result) => {
        if (!current()) return;
        update({ progress: 1, result, error: null });
        done(result.recommended);
      },
      (failure: Error) => {
        if (current() && !(failure instanceof LineupSuperseded)) {
          update({ progress: 0, result: null, error: failure.message });
        }
      }
    );
  };

  const handleRecommendHero = () => {
    if (unchosenSupportHeroes.length === 0) return;
    setSelectedRecHero(null);
    setHeroRecDialog(true);
    // A hero the player searched for meanwhile stays selected.
    requestSupport('hero', 1, unchosenSupportHeroes, setHeroRec, ([hero]) =>
      setSelectedRecHero((current) => current ?? hero ?? null)
    );
  };

  const handleRecommendSkills = () => {
    if (openSupportSkillSlots === 0 || unchosenSupportSkills.length === 0) return;
    setSelectedRecSkills([]);
    setSkillRecDialog(true);
    requestSupport('skill', openSupportSkillSlots, unchosenSupportSkills, setSkillRec, (skills) =>
      setSelectedRecSkills((current) => (current.length ? current : skills))
    );
  };

  const closeSupportDialogs = () => {
    supportRequestRef.current++;
    setHeroRecDialog(false);
    setSkillRecDialog(false);
  };

  const handleToggleRecSkill = (skill: string) => {
    setSelectedRecSkills(prev =>
      prev.includes(skill)
        ? prev.filter(s => s !== skill)
        : prev.length < openSupportSkillSlots
          ? [...prev, skill]
          : prev
    );
  };

  const handleAddHeroToTeam = () => {
    if (selectedRecHero) {
      dispatch({ type: 'SET_SUPPORT_HERO', hero: selectedRecHero });
      closeSupportDialogs();
    }
  };

  const handleAddSkillsToTeam = () => {
    if (selectedRecSkills.length > 0 && selectedRecSkills.length <= openSupportSkillSlots) {
      dispatch({
        type: 'SET_SUPPORT_SKILLS',
        skills: [...new Set([...normalizedSupportSkills, ...selectedRecSkills])].slice(0, 2),
      });
      closeSupportDialogs();
    }
  };

  const handleRemoveSupportHero = () => {
    dispatch({ type: 'REMOVE_SUPPORT_HERO' });
  };

  const handleRemoveSupportSkill = (skill: string) => {
    dispatch({ type: 'REMOVE_SUPPORT_SKILL', skill });
  };

  const canEdit = Boolean(editable && availableHeroes && availableSkills && onUpdateTeam);

  /** One ranked candidate in a support dialog. */
  const candidateRow = (name: string, gain: number, selected: boolean, onClick: () => void) => (
    <Box component="li" key={name} sx={{ listStyle: 'none', mb: 0.5 }}>
      <ButtonBase
        onClick={onClick}
        aria-pressed={selected}
        sx={{
          display: 'flex',
          width: '100%',
          px: 1,
          py: 0.5,
          justifyContent: 'space-between',
          gap: 1,
          border: '1.5px solid',
          borderColor: selected ? 'primary.main' : 'divider',
          borderRadius: '8px',
          bgcolor: selected ? 'action.selected' : 'transparent',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <Typography component="span" data-testid="support-candidate" sx={{ fontWeight: 700 }}>{name}</Typography>
        <Typography component="span" variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          阵容评分 {signed(gain)}
        </Typography>
      </ButtonBase>
    </Box>
  );

  return (
    <Box
      component="section"
      aria-label="当前阵容"
      sx={{ p: 1.25, mb: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper' }}
    >
      <Box
        data-testid="current-roster-header"
        sx={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 0.5, mb: 0.5, minWidth: 0 }}
      >
        <Typography
          component="h2"
          variant="h2"
          sx={{ height: 44, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', mr: 0.5 }}
        >
          当前阵容
        </Typography>
        {canEdit && (
          <>
            {editMode && (
              <Button size="small" variant="outlined" onClick={handleCancelEdit} sx={{ height: 44, minWidth: 44, px: 1 }}>
                取消
              </Button>
            )}
            <Button
              size="small"
              variant={editMode ? 'contained' : 'text'}
              startIcon={editMode ? <CheckIcon /> : <EditIcon />}
              aria-label={editMode ? '保存修改' : '编辑队伍'}
              onClick={handleEditToggle}
              sx={{
                height: 44,
                minWidth: { xs: 44, sm: 84 },
                px: { xs: 0, sm: 1 },
                '& .MuiButton-startIcon': { m: 0, mr: { sm: 0.5 } },
                '& svg': { fontSize: 16 },
              }}
            >
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                {editMode ? '保存修改' : '编辑队伍'}
              </Box>
            </Button>
          </>
        )}
        {selectedSeason !== null && (
          <Chip
            label={
              <>
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  赛季 {selectedSeason}
                </Box>
                <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
                  S{selectedSeason}
                </Box>
              </>
            }
            size="small"
            variant="outlined"
            color="primary"
            data-testid="current-season-chip"
            sx={{ ml: 'auto', height: 30, fontWeight: 700 }}
          />
        )}
      </Box>

      {editMode && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          添加或移除后，点「保存修改」生效。
        </Typography>
      )}

      <Box sx={{ display: 'grid', gap: 1.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="div" variant="subtitle2" sx={{ mb: 0.5 }}>
            武将 ({(editMode ? editedHeroes.length : heroes.length) + (supportHero ? 1 : 0)})
          </Typography>
          {editMode && (
            <Box sx={{ mb: 1 }}>
              <CardSearch
                items={supportAvailableHeroes.filter((h) => h !== supportHero && !editedHeroes.includes(h))}
                kind="hero"
                onPick={handleAddHero}
                label="添加武将..."
                placeholder="搜索武将..."
              />
            </Box>
          )}
          <CardList
            kind="hero"
            supportItems={supportHero ? [supportHero] : []}
            onRemoveSupport={editable ? handleRemoveSupportHero : undefined}
            items={editMode ? editedHeroes : heroes}
            onRemove={editMode ? handleRemoveHero : undefined}
            dimmedItems={editMode ? undefined : allocatedHeroes}
            wrapCard={editMode ? undefined : wrapCard && ((item, card) => wrapCard('hero', item, card))}
            actions={
              editable && !supportHero
                ? [{ label: '推荐支援武将', onClick: handleRecommendHero, disabled: unchosenSupportHeroes.length === 0 }]
                : []
            }
          />
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <Typography component="div" variant="subtitle2" sx={{ mb: 0.5 }}>
            战法 ({(editMode ? editedSkills.length : skills.length) + normalizedSupportSkills.length})
          </Typography>
          {editMode && (
            <Box sx={{ mb: 1 }}>
              <CardSearch
                items={supportAvailableSkills.filter((s) => !normalizedSupportSkills.includes(s) && !editedSkills.includes(s))}
                kind="tactic"
                onPick={handleAddSkill}
                label="添加战法..."
                placeholder="搜索战法..."
              />
            </Box>
          )}
          <CardList
            kind="tactic"
            supportItems={normalizedSupportSkills}
            onRemoveSupport={editable ? handleRemoveSupportSkill : undefined}
            items={editMode ? editedSkills : skills}
            onRemove={editMode ? handleRemoveSkill : undefined}
            dimmedItems={editMode ? undefined : allocatedSkills}
            wrapCard={editMode ? undefined : wrapCard && ((item, card) => wrapCard('skill', item, card))}
            actions={
              editable
                ? Array.from({ length: openSupportSkillSlots }, () => ({
                    label: '推荐支援战法',
                    onClick: handleRecommendSkills,
                    disabled: unchosenSupportSkills.length === 0,
                  }))
                : []
            }
          />
        </Box>
      </Box>

      <Dialog
        open={editable && heroRecDialog}
        onClose={closeSupportDialogs}
        maxWidth="sm"
        fullWidth
        sx={teamBuilderInteractionPolicy}
      >
        <DialogTitle>推荐支援武将</DialogTitle>
        <DialogContent>
          <Box sx={{ mb: 1.5 }}>
            <CardSearch
              items={supportAvailableHeroes.filter((h) => !heroes.includes(h) && h !== supportHero && h !== selectedRecHero)}
              kind="hero"
              onPick={(hero) => setSelectedRecHero(hero)}
              label="搜索武将..."
              placeholder="也可以自己搜一个武将"
            />
          </Box>
          {!heroRec?.result ? (
            heroRec && <SupportProgress request={heroRec} label="候选武将" />
          ) : heroRec.result.single.length > 0 ? (
            <>
              <Alert severity="success" sx={{ mb: 1.5 }}>
                推荐武将：<strong>{heroRec.result.recommended[0]}</strong>
              </Alert>
              <Typography component="div" variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
                分数是带上后阵容评分的变化
              </Typography>
              <Box component="ul" aria-label="候选武将" sx={{ m: 0, p: 0 }}>
                {heroRec.result.single
                  .slice(0, SUPPORT_LIST_LENGTH)
                  .map(({ cards: [hero], lineup }) =>
                    candidateRow(hero, lineup.score - heroRec.result!.base, selectedRecHero === hero, () =>
                      setSelectedRecHero(hero)
                    )
                  )}
              </Box>
            </>
          ) : (
            <Alert severity="info">暂无可推荐的武将。</Alert>
          )}
          {selectedRecHero &&
            !heroRec?.result?.single
              .slice(0, SUPPORT_LIST_LENGTH)
              .some(({ cards: [hero] }) => hero === selectedRecHero) && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                已选：{selectedRecHero}
              </Typography>
            )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeSupportDialogs}>关闭</Button>
          <Button variant="contained" onClick={handleAddHeroToTeam} disabled={!selectedRecHero}>
            设为支援武将
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={editable && skillRecDialog}
        onClose={closeSupportDialogs}
        maxWidth="sm"
        fullWidth
        sx={teamBuilderInteractionPolicy}
      >
        <DialogTitle>推荐支援战法</DialogTitle>
        <DialogContent>
          <Box sx={{ mb: 1.5 }}>
            <CardSearch
              items={supportAvailableSkills.filter((s) => !skills.includes(s) && !(supportSkills || []).includes(s) && !selectedRecSkills.includes(s))}
              kind="tactic"
              onPick={(skill) => {
                if (selectedRecSkills.length < openSupportSkillSlots && !selectedRecSkills.includes(skill)) {
                  setSelectedRecSkills([...selectedRecSkills, skill]);
                }
              }}
              label="搜索战法..."
              placeholder={`也可以自己搜（还可选 ${openSupportSkillSlots} 个）`}
            />
            {selectedRecSkills.length > 0 && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="caption" color="text.secondary">
                  本次已选 {selectedRecSkills.length}/{openSupportSkillSlots} 个战法：
                </Typography>
                {selectedRecSkills.map((s, i) => (
                  <Chip key={i} label={s} color="secondary" size="small" sx={{ ml: 0.5 }} onDelete={() => handleToggleRecSkill(s)} />
                ))}
              </Box>
            )}
          </Box>
          {!skillRec?.result ? (
            skillRec && <SupportProgress request={skillRec} label="候选战法" />
          ) : skillRec.result.single.length > 0 ? (
            <>
              <Alert severity="success" sx={{ mb: 1.5 }}>
                推荐战法：{skillRec.result.recommended.map((skill) => (
                  <Chip key={skill} label={skill} color="secondary" size="small" sx={{ ml: 0.5 }} />
                ))}
              </Alert>
              <Typography component="div" variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
                分数是单独带上后阵容评分的变化
              </Typography>
              <Box component="ul" aria-label="候选战法" sx={{ m: 0, p: 0 }}>
                {skillRec.result.single
                  .slice(0, SUPPORT_LIST_LENGTH)
                  .map(({ cards: [skill], lineup }) =>
                    candidateRow(skill, lineup.score - skillRec.result!.base, selectedRecSkills.includes(skill), () =>
                      handleToggleRecSkill(skill)
                    )
                  )}
              </Box>
            </>
          ) : (
            <Alert severity="info">暂无可推荐的战法。</Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeSupportDialogs}>关闭</Button>
          <Button
            variant="contained"
            color="secondary"
            onClick={handleAddSkillsToTeam}
            disabled={selectedRecSkills.length === 0 || selectedRecSkills.length > openSupportSkillSlots}
          >
            设为支援战法
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default CurrentTeam;
