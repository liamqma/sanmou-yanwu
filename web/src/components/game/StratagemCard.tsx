import { useState } from 'react';
import { Typography, Box, Button, Alert, Dialog, DialogTitle, DialogContent, DialogActions, Chip } from '@mui/material';
import CardSearch from '../common/CardSearch';
import { SupportCandidateRow, SupportProgress } from './SupportRanking';
import { SUPPORT_LIST_LENGTH, useSupportRequest, type SupportRequest } from '../../hooks/useSupportRequest';
import { useGame } from '../../context/GameContext';
import { stratagemSupportSkills } from '../../services/gameLogic';
import type { StratagemKind, StratagemRecord, StratagemStage } from '../../types/game';
import { teamBuilderInteractionPolicy } from '../../theme/teamBuilderInteractions';

const KIND_LABELS: Record<StratagemKind, string> = {
  hero: '重随武将',
  skill: '重随战法',
  support: '支援上品战法',
};

const describe = (record: StratagemRecord): string =>
  record.kind === 'support'
    ? `${KIND_LABELS.support}：${record.added.join('、')}`
    : `${KIND_LABELS[record.kind]}：${record.removed.join('、')} → ${record.added.join('、')}`;

const toggle = (items: string[], item: string, limit: number): string[] =>
  items.includes(item)
    ? items.filter((current) => current !== item)
    : items.length < limit
      ? [...items, item]
      : items;

const PickButtons = ({
  label,
  items,
  selected,
  onToggle,
}: {
  label: string;
  items: string[];
  selected: string[];
  onToggle: (item: string) => void;
}) => (
  <Box role="group" aria-label={label} sx={{ mb: 2 }}>
    <Typography component="div" variant="subtitle2" sx={{ mb: 0.5 }}>
      {label}
    </Typography>
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
      {items.map((item) => (
        <Button
          key={item}
          size="small"
          variant={selected.includes(item) ? 'contained' : 'outlined'}
          aria-pressed={selected.includes(item)}
          onClick={() => onToggle(item)}
          sx={{ minHeight: 36 }}
        >
          {item}
        </Button>
      ))}
    </Box>
  </Box>
);

const StratagemCard = ({ stage }: { stage: StratagemStage }) => {
  const { state, dispatch } = useGame();
  const { gameState, currentRoundInputs, availableHeroes, regularSkills, orangeRegularSkills, heroMetadata, skillMetadata, selectedSeason } = state;
  const [open, setOpen] = useState<StratagemKind | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [supportRec, setSupportRec] = useState<SupportRequest | null>(null);

  const records = gameState?.stratagems ?? [];
  const extraSupportSkills = stratagemSupportSkills(gameState);
  const poolHeroes = [...(gameState?.current_heroes ?? []), ...(gameState?.support_hero ? [gameState.support_hero] : [])];
  const poolSkills = [...(gameState?.current_skills ?? []), ...(gameState?.support_skills ?? []), ...extraSupportSkills];
  const supportRequest = useSupportRequest(poolHeroes, poolSkills);

  const excluded = new Set([...poolHeroes, ...poolSkills, ...Object.values(currentRoundInputs).flat()]);
  const heroCandidates = availableHeroes.filter((hero) => {
    const season = heroMetadata[hero]?.season;
    return !excluded.has(hero) && (selectedSeason >= 4 || season === undefined || season <= selectedSeason);
  });
  const skillCandidates = regularSkills.filter((skill) => {
    const season = skillMetadata[skill]?.season;
    return !excluded.has(skill) && (season === undefined || season <= selectedSeason);
  });
  const orange = new Set(orangeRegularSkills);
  const purpleCandidates = skillCandidates.filter((skill) => !orange.has(skill));

  if (!gameState) return null;

  const begin = (kind: StratagemKind) => {
    setRemoved([]);
    setAdded([]);
    setOpen(kind);
    if (kind === 'support') {
      supportRequest.start('purple', 1, purpleCandidates, setSupportRec, ([skill]) =>
        setAdded((current) => (current.length || !skill ? current : [skill]))
      );
    }
  };

  const close = () => {
    supportRequest.cancel();
    setOpen(null);
  };

  const record = () => {
    if (!open) return;
    dispatch({ type: 'RECORD_STRATAGEM', record: { stage, kind: open, removed, added } });
    close();
  };

  const required = open === 'hero' ? [1, 1] : open === 'skill' ? [2, 2] : [0, 1];
  const ready = removed.length === required[0] && added.length === required[1];
  const stageRecords = records
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.stage === stage);
  const used = stageRecords.length > 0;

  const addedChips = (
    <Box sx={{ mt: 1, display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
      {added.map((card) => (
        <Chip
          key={card}
          label={card}
          color="secondary"
          size="small"
          onDelete={() => setAdded(added.filter((current) => current !== card))}
        />
      ))}
    </Box>
  );

  return (
    <Box
      component="section"
      aria-label="锦囊"
      sx={{ mb: 1.5, p: { xs: 1.5, sm: 2 }, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper' }}
    >
      <Typography component="h2" variant="h2">锦囊</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {used ? '每次锦囊只能三选一，要改选先撤销' : '在游戏里用了哪一个，就在这里记一下'}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button variant="outlined" onClick={() => begin('hero')} disabled={used || gameState.current_heroes.length === 0 || heroCandidates.length === 0}>
          {KIND_LABELS.hero}
        </Button>
        <Button variant="outlined" onClick={() => begin('skill')} disabled={used || gameState.current_skills.length < 2 || skillCandidates.length < 2}>
          {KIND_LABELS.skill}
        </Button>
        <Button variant="outlined" color="secondary" onClick={() => begin('support')} disabled={used || purpleCandidates.length === 0}>
          {KIND_LABELS.support}
        </Button>
      </Box>
      {stageRecords.length > 0 && (
        <Box component="ul" aria-label="已记录的锦囊" sx={{ m: 0, mt: 1, p: 0 }}>
          {stageRecords.map(({ entry, index }) => (
            <Box component="li" key={index} sx={{ listStyle: 'none', display: 'flex', alignItems: 'center', gap: 1, py: 0.25 }}>
              <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{describe(entry)}</Typography>
              <Button size="small" onClick={() => dispatch({ type: 'UNDO_STRATAGEM', index })}>
                撤销
              </Button>
            </Box>
          ))}
        </Box>
      )}

      <Dialog open={open !== null} onClose={close} maxWidth="sm" fullWidth sx={teamBuilderInteractionPolicy}>
        <DialogTitle>{open ? KIND_LABELS[open] : ''}</DialogTitle>
        <DialogContent>
          {open === 'hero' && (
            <>
              <PickButtons
                label="换掉的武将"
                items={gameState.current_heroes}
                selected={removed}
                onToggle={(hero) => setRemoved(removed.includes(hero) ? [] : [hero])}
              />
              <Typography component="div" variant="subtitle2" sx={{ mb: 0.5 }}>换来的武将</Typography>
              <CardSearch
                items={heroCandidates.filter((hero) => !added.includes(hero))}
                kind="hero"
                onPick={(hero) => setAdded([hero])}
                label="搜索换来的武将..."
              />
              {addedChips}
            </>
          )}
          {open === 'skill' && (
            <>
              <PickButtons
                label="换掉的两个战法"
                items={gameState.current_skills}
                selected={removed}
                onToggle={(skill) => setRemoved(toggle(removed, skill, 2))}
              />
              <Typography component="div" variant="subtitle2" sx={{ mb: 0.5 }}>换来的两个战法</Typography>
              <CardSearch
                items={skillCandidates.filter((skill) => !added.includes(skill))}
                kind="tactic"
                onPick={(skill) => setAdded(toggle(added, skill, 2))}
                label="搜索换来的战法..."
                placeholder={`搜索换来的战法（已选 ${added.length}/2）`}
              />
              {addedChips}
            </>
          )}
          {open === 'support' && (
            <>
              <Box sx={{ mb: 1.5 }}>
                <CardSearch
                  items={purpleCandidates.filter((skill) => !added.includes(skill))}
                  kind="tactic"
                  onPick={(skill) => setAdded([skill])}
                  label="搜索战法..."
                  placeholder="也可以自己搜一个紫色战法"
                />
                {added.length > 0 && (
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    已选：{added[0]}
                  </Typography>
                )}
              </Box>
              {!supportRec?.result ? (
                supportRec && <SupportProgress request={supportRec} label="候选战法" />
              ) : supportRec.result.single.length > 0 ? (
                <>
                  <Typography component="div" variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
                    分数是带上后阵容评分的变化，排序还参考了高手实际选的支援
                  </Typography>
                  <Box component="ul" aria-label="候选战法" sx={{ m: 0, p: 0 }}>
                    {supportRec.result.single
                      .slice(0, SUPPORT_LIST_LENGTH)
                      .map(({ cards: [skill], lineup }) => (
                        <SupportCandidateRow
                          key={skill}
                          name={skill}
                          gain={lineup.score - supportRec.result!.base}
                          selected={added.includes(skill)}
                          onClick={() => setAdded([skill])}
                        />
                      ))}
                  </Box>
                </>
              ) : (
                <Alert severity="info">暂无可推荐的战法。</Alert>
              )}
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>关闭</Button>
          <Button variant="contained" color={open === 'support' ? 'secondary' : 'primary'} onClick={record} disabled={!ready}>
            {open === 'support' ? '设为支援战法' : '记录'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default StratagemCard;
