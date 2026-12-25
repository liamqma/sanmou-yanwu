import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { usualAlloc } from '../../../../sim/engine/formations.mjs';
import { brandFont, uiColors } from '../../theme/theme';
import { loadHeroStats, type HeroStats } from '../../services/heroStats';
import { cardName } from '../../data';
import {
  MAX_RED,
  STAT_KEYS,
  STAT_LABELS,
  freePoints,
  recommendPoints,
  spreadOf,
  stepLevel,
  stepStat,
  washPoints,
  withRed,
  type SetupHero,
} from '../../services/simulatorSetup';

const REPEAT_DELAY = 400;
const REPEAT_EVERY = 60;

const RepeatButton = ({
  label,
  disabled,
  onStep,
  children,
}: {
  label: string;
  disabled: boolean;
  onStep: () => void;
  children: ReactNode;
}) => {
  const timer = useRef<number | null>(null);
  const step = useRef(onStep);
  step.current = onStep;
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);
  useEffect(() => stop, []);
  const start = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    stop();
    step.current();
    const repeat = (delay: number) => {
      timer.current = window.setTimeout(() => {
        step.current();
        repeat(REPEAT_EVERY);
      }, delay);
    };
    repeat(REPEAT_DELAY);
  };
  return (
    <Button
      variant="outlined"
      aria-label={label}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        if (event.detail === 0) step.current();
      }}
      sx={{ minWidth: 40, width: 40, minHeight: 40, p: 0, flex: 'none', touchAction: 'manipulation' }}
    >
      {children}
    </Button>
  );
};

const rowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 1,
  minHeight: 52,
  px: 1.25,
  borderRadius: '8px',
  bgcolor: 'background.default',
  border: '1px solid',
  borderColor: 'divider',
};

const Stepper = ({
  name,
  value,
  canLower,
  canRaise,
  onStep,
}: {
  name: string;
  value: ReactNode;
  canLower: boolean;
  canRaise: boolean;
  onStep: (delta: 1 | -1) => void;
}) => (
  <Box sx={{ ...rowSx, flex: 1, minWidth: 0 }}>
    <Typography component="span" sx={{ fontWeight: 700, fontSize: 14, minWidth: 0 }}>
      {name}
    </Typography>
    <Typography
      component="span"
      data-testid={`simulator-value-${name}`}
      sx={{ flex: '1 0 auto', fontSize: 15, fontWeight: 600, color: 'secondary.main', fontVariantNumeric: 'tabular-nums' }}
    >
      {value}
    </Typography>
    <RepeatButton label={`减少${name}`} disabled={!canLower} onStep={() => onStep(-1)}>
      <RemoveIcon fontSize="small" />
    </RepeatButton>
    <RepeatButton label={`增加${name}`} disabled={!canRaise} onStep={() => onStep(1)}>
      <AddIcon fontSize="small" />
    </RepeatButton>
  </Box>
);

const statText = (value: number) => String(Math.round(value * 100) / 100);
const BADGE_WIDTH = 28;

interface HeroPointsDialogProps {
  open: boolean;
  hero: SetupHero | null;
  onUpdate: (update: (hero: SetupHero) => SetupHero) => void;
  onReplace: () => void;
  onClose: () => void;
}

const HeroPointsDialog = ({ open, hero, onUpdate, onReplace, onClose }: HeroPointsDialogProps) => {
  const [stats, setStats] = useState<HeroStats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || stats) return;
    let current = true;
    setFailed(false);
    loadHeroStats().then(
      (loaded) => {
        if (current) setStats(loaded);
      },
      () => {
        if (current) setFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, [open, stats]);

  const base = hero?.name ? stats?.[hero.name] : undefined;
  const usual = base ? STAT_KEYS.indexOf(usualAlloc({ name: hero?.name ?? '', stats: base })) : -1;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontFamily: brandFont }}>{hero?.name}</DialogTitle>
      <DialogContent sx={{ px: { xs: 1.5, sm: 3 } }}>
        {hero && base ? (
          <Box sx={{ display: 'grid', gap: 1 }}>
            <Box sx={{ display: 'grid', gap: 0.75, pl: `${BADGE_WIDTH + 8}px` }}>
              <Stepper
                name="红度"
                value={hero.red}
                canLower={hero.red > 0}
                canRaise={hero.red < MAX_RED}
                onStep={(delta) => onUpdate((current) => withRed(current, current.red + delta, usual))}
              />
              <Stepper
                name="品级"
                value={hero.grade}
                canLower={hero.grade > 0}
                canRaise={hero.grade < MAX_RED}
                onStep={(delta) => onUpdate((current) => stepLevel(current, 'grade', delta))}
              />
              <Typography variant="caption" color="text.secondary">
                自带战法红度随品级变化
              </Typography>
              {([0, 1] as const).map((field) => hero.skills[field] && (
                <Stepper
                  key={field}
                  name={`${cardName(hero.skills[field])}红度`}
                  value={hero.carriedRed[field]}
                  canLower={hero.carriedRed[field] > 0}
                  canRaise={hero.carriedRed[field] < MAX_RED}
                  onStep={(delta) => onUpdate((current) => stepLevel(current, field, delta))}
                />
              ))}
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: `${BADGE_WIDTH + 8}px` }}>
              <Button
                variant="outlined"
                size="small"
                startIcon={<RestartAltIcon />}
                onClick={() => onUpdate(washPoints)}
                sx={{ flex: 'none' }}
              >
                洗点
              </Button>
              <Box sx={{ ...rowSx, minHeight: 40, flex: 1, justifyContent: 'flex-end', gap: 1.5 }}>
                <Typography component="span" variant="body2" color="text.secondary">
                  可使用
                </Typography>
                <Typography component="span" data-testid="simulator-free-points" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {freePoints(hero, usual)}
                </Typography>
              </Box>
            </Box>
            {STAT_KEYS.map((key, stat) => {
              const added = spreadOf(hero, usual)[stat];
              return (
                <Box key={key} data-testid={`simulator-stat-${key}`} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ width: BADGE_WIDTH, flex: 'none', display: 'grid', placeItems: 'center' }}>
                    {stat === usual && (
                      <Box
                        component="span"
                        aria-label="推荐加点的属性"
                        sx={{
                          display: 'grid',
                          placeItems: 'center',
                          width: 24,
                          height: 30,
                          borderRadius: '6px',
                          bgcolor: uiColors.gold[100],
                          border: '1px solid',
                          borderColor: uiColors.gold[300],
                          color: uiColors.gold[800],
                          fontFamily: brandFont,
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                      >
                        荐
                      </Box>
                    )}
                  </Box>
                  <Stepper
                    name={STAT_LABELS[stat]}
                    value={added > 0 ? `${statText(base[key] + added)}(+${added})` : statText(base[key])}
                    canLower={added > 0}
                    canRaise={freePoints(hero, usual) > 0}
                    onStep={(delta) => onUpdate((current) => stepStat(current, stat, delta, usual))}
                  />
                </Box>
              );
            })}
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary" role="status">
            {failed ? '武将属性加载失败，请稍后再试。' : '正在载入武将属性…'}
          </Typography>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="outlined" onClick={() => onUpdate(recommendPoints)} disabled={!base} sx={{ mr: 'auto' }}>
          推荐加点
        </Button>
        <Button onClick={onReplace}>更换武将</Button>
        <Button variant="contained" onClick={onClose}>
          完成
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default HeroPointsDialog;
