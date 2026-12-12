import { useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { uiColors } from '../../theme/theme';
import { SimCard } from './SimTeamCard';
import { ALLOCATIONS, MAX_RED, type SetupHero, type SetupTeam } from '../../services/simulatorSetup';
import type { Allocation, HeroTotals, PairResult, SampleLog } from '../../services/simulatorProtocol';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const whole = (value: number) => Math.round(value).toLocaleString('en-US');
const LOW_RATE = 0.35;

const Meter = ({ value, height = 10, label }: { value: number; height?: number; label: string }) => (
  <Box
    role="meter"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(value * 100)}
    sx={{ display: 'flex', height, borderRadius: height / 2, overflow: 'hidden', bgcolor: uiColors.seal[200] }}
  >
    <Box sx={{ width: `${value * 100}%`, bgcolor: 'primary.main' }} />
  </Box>
);

const BigFigure = ({ value, label }: { value: number; label: string }) => (
  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.25 }}>
    <Typography
      component="strong"
      sx={{ fontSize: 48, fontWeight: 700, lineHeight: 1, color: 'primary.dark', fontVariantNumeric: 'tabular-nums' }}
    >
      {percent(value)}
    </Typography>
    <Typography component="span" sx={{ fontWeight: 700 }}>
      {label}
    </Typography>
  </Box>
);

const groupCell = { pt: 1.25, pb: 0.5, borderBottom: 0, fontSize: 12, fontWeight: 700, color: 'text.secondary' };
const cell = { px: 0.5, py: 0.75, fontSize: 13, fontVariantNumeric: 'tabular-nums' };

const HeroRows = ({ label, heroes }: { label: string; heroes: HeroTotals[] }) => (
  <>
    <TableRow>
      <TableCell colSpan={3} sx={{ ...cell, ...groupCell }}>
        {label}
      </TableCell>
    </TableRow>
    {heroes.map((hero) => (
      <TableRow key={hero.name} data-testid="simulator-hero-row">
        <TableCell sx={cell}>{hero.name}</TableCell>
        <TableCell align="right" sx={cell}>
          {whole(hero.damage)}
        </TableCell>
        <TableCell align="right" sx={cell}>
          {whole(hero.healing)}
        </TableCell>
      </TableRow>
    ))}
  </>
);

export const PairResultView = ({
  result,
  onSample,
  onBack,
}: {
  result: PairResult;
  onSample: () => void;
  onBack: () => void;
}) => (
  <Box component="section" aria-label="模拟结果">
    <SimCard label="胜率">
      <BigFigure value={result.winRate} label="我方胜率" />
      <Box sx={{ mt: 1.25, mb: 0.75 }}>
        <Meter value={result.winRate} label="我方胜率" />
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'text.secondary' }}>
        <span>我方赢 {result.wins} 场</span>
        <span>对手赢 {result.losses} 场</span>
      </Box>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1.25 }}>
        平均打 {result.rounds.toFixed(1)} 回合
      </Typography>
    </SimCard>
    <SimCard label="平均每场">
      <Table size="small" aria-label="平均每场伤害和治疗">
        <TableHead>
          <TableRow>
            <TableCell sx={{ ...cell, fontSize: 12, fontWeight: 700, color: 'text.secondary' }}>平均每场</TableCell>
            <TableCell align="right" sx={{ ...cell, fontSize: 12, fontWeight: 700, color: 'text.secondary' }}>
              伤害
            </TableCell>
            <TableCell align="right" sx={{ ...cell, fontSize: 12, fontWeight: 700, color: 'text.secondary' }}>
              治疗
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <HeroRows label="我方" heroes={result.mine} />
          <HeroRows label="对手" heroes={result.theirs} />
        </TableBody>
      </Table>
    </SimCard>
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
      <Button variant="outlined" onClick={onSample}>
        看一场战报
      </Button>
      <Button variant="outlined" onClick={onBack}>
        改阵容再试
      </Button>
    </Box>
  </Box>
);

const SHOWN_TEAMS = 7;

export interface TeamRow {
  names: string[];
  winRate: number | null;
}

export const AllResultView = ({
  rows,
  average,
  onPick,
  onBack,
}: {
  rows: TeamRow[];
  average: number | null;
  onPick: (index: number) => void;
  onBack: () => void;
}) => {
  const [expanded, setExpanded] = useState(false);
  const finished = rows.map((row, index) => ({ ...row, index })).filter((row) => row.winRate !== null);
  const shown = expanded ? finished : finished.slice(0, SHOWN_TEAMS);
  const hidden = finished.length - SHOWN_TEAMS;
  return (
    <Box component="section" aria-label="模拟结果">
      {average !== null && (
        <SimCard label="平均胜率">
          <BigFigure value={average} label="平均胜率" />
          <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1 }}>
            对 {rows.length} 支常见队伍，每支按用它的玩家各自的配法取平均
          </Typography>
        </SimCard>
      )}
      {finished.length > 0 && (
        <SimCard label="各队胜率">
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {shown.map((row, position) => (
              <Box component="li" key={row.index} sx={{ borderTop: position ? '1px dashed' : 0, borderColor: 'divider' }}>
                <ButtonBase
                  onClick={() => onPick(row.index)}
                  data-testid="simulator-common-team-row"
                  sx={{ display: 'block', width: '100%', textAlign: 'left', py: 1, borderRadius: 1 }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                    <Typography component="span" sx={{ flex: 1, fontSize: 14, fontWeight: 600 }}>
                      {row.names.join(' · ')}
                    </Typography>
                    <Typography
                      component="strong"
                      sx={{
                        fontSize: 15,
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        color: (row.winRate ?? 0) < LOW_RATE ? 'error.main' : 'text.primary',
                      }}
                    >
                      {percent(row.winRate ?? 0)}
                    </Typography>
                  </Box>
                  <Box sx={{ mt: 0.75 }}>
                    <Meter value={row.winRate ?? 0} height={6} label={`对${row.names.join('、')}的胜率`} />
                  </Box>
                </ButtonBase>
              </Box>
            ))}
          </Box>
          {!expanded && hidden > 0 && (
            <Button variant="text" size="small" onClick={() => setExpanded(true)} sx={{ px: 0, minHeight: 32 }}>
              其余 {hidden} 支 ›
            </Button>
          )}
          <Typography variant="caption" component="p" color="text.secondary">
            点一行看这一对的明细和战报
          </Typography>
        </SimCard>
      )}
      <Button variant="outlined" fullWidth onClick={onBack}>
        改阵容再试
      </Button>
    </Box>
  );
};

const OUTCOME = { win: '我方胜', loss: '对手胜', draw: '平局' };
const LINE_COLOR: Record<string, string> = {
  launch: 'primary.dark',
  heal: 'success.dark',
  dead: 'error.main',
};

export const BattleLogDialog = ({
  open,
  log,
  busy,
  onAnother,
  onClose,
}: {
  open: boolean;
  log: SampleLog | null;
  busy: boolean;
  onAnother: () => void;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
    <DialogTitle>一场战报</DialogTitle>
    <DialogContent dividers>
      {log ? (
        <>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            {OUTCOME[log.outcome]}，打了 {log.rounds} 回合
          </Typography>
          {log.log.map(({ round, lines }) => (
            <Box key={round} component="section" aria-label={round ? `第 ${round} 回合` : '战前'} sx={{ mb: 1.5 }}>
              <Typography component="h3" variant="h3" sx={{ mb: 0.5 }}>
                {round ? `第 ${round} 回合` : '战前'}
              </Typography>
              {lines.map((line, index) => (
                <Typography
                  key={index}
                  variant="body2"
                  sx={{ color: LINE_COLOR[line.kind] ?? 'text.primary', lineHeight: 1.5 }}
                >
                  {line.text}
                </Typography>
              ))}
            </Box>
          ))}
        </>
      ) : (
        <Typography variant="body2" color="text.secondary" role="status">
          正在生成战报…
        </Typography>
      )}
    </DialogContent>
    <DialogActions>
      <Button onClick={onAnother} disabled={busy}>
        再看一场
      </Button>
      <Button onClick={onClose}>关闭</Button>
    </DialogActions>
  </Dialog>
);

export const CommonTeamDialog = ({
  open,
  teams,
  onPick,
  onClose,
}: {
  open: boolean;
  teams: string[][];
  onPick: (index: number) => void;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
    <DialogTitle>从常见队伍里选</DialogTitle>
    <DialogContent>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {teams.map((names, index) => (
          <Box component="li" key={names.join()} sx={{ borderTop: index ? '1px dashed' : 0, borderColor: 'divider' }}>
            <ButtonBase onClick={() => onPick(index)} sx={{ width: '100%', justifyContent: 'flex-start', py: 1.25, fontSize: 14 }}>
              {names.join(' · ')}
            </ButtonBase>
          </Box>
        ))}
      </Box>
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>取消</Button>
    </DialogActions>
  </Dialog>
);

interface SettingsRow {
  group: string;
  slot: number;
  hero: SetupHero;
}

export const SettingsDialog = ({
  open,
  teams,
  onChange,
  onClose,
}: {
  open: boolean;
  teams: { label: string; team: SetupTeam }[];
  onChange: (group: number, slot: number, hero: SetupHero) => void;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
    <DialogTitle>加点和红度</DialogTitle>
    <DialogContent>
      {teams.map(({ label, team }, group) => {
        const rows: SettingsRow[] = team.heroes.flatMap((hero, slot) => (hero.name ? [{ group: label, slot, hero }] : []));
        if (rows.length === 0) return null;
        return (
          <Box key={label} component="section" aria-label={label} sx={{ mb: 1.5 }}>
            <Typography component="h3" variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>
              {label}
            </Typography>
            {rows.map(({ slot, hero }) => (
              <Box key={slot} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
                <Typography sx={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{hero.name}</Typography>
                <Select
                  size="small"
                  value={hero.red}
                  onChange={(event) => onChange(group, slot, { ...hero, red: Number(event.target.value) })}
                  inputProps={{ 'aria-label': `${label}${hero.name}红度` }}
                  renderValue={(value) => `红度 ${value}`}
                  sx={{ fontSize: 13, minWidth: 92 }}
                >
                  {Array.from({ length: MAX_RED + 1 }, (_, red) => (
                    <MenuItem key={red} value={red}>
                      {red}
                    </MenuItem>
                  ))}
                </Select>
                <Select
                  size="small"
                  value={hero.alloc}
                  onChange={(event) => onChange(group, slot, { ...hero, alloc: event.target.value as Allocation })}
                  inputProps={{ 'aria-label': `${label}${hero.name}加点` }}
                  sx={{ fontSize: 13, minWidth: 84 }}
                >
                  {ALLOCATIONS.map(({ value, label: name }) => (
                    <MenuItem key={value} value={value}>
                      {name}
                    </MenuItem>
                  ))}
                </Select>
              </Box>
            ))}
          </Box>
        );
      })}
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>完成</Button>
    </DialogActions>
  </Dialog>
);
