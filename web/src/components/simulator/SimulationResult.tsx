import { Alert, Box, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import ResponsiveDisclosure from '../common/ResponsiveDisclosure';
import type { HeroSummary, Outcome, SimOutput } from '../../sim';
import { ACCURACY } from '../../sim/meta';
import { SIDE_NAMES } from '../../services/simulatorForm';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const whole = (value: number) => Math.round(value).toLocaleString('zh-CN');
const OUTCOMES: { key: Outcome; label: string; color: string }[] = [
  { key: 'attacker', label: `${SIDE_NAMES[0]}胜`, color: 'primary.main' },
  { key: 'draw', label: '平局', color: 'text.disabled' },
  { key: 'defensive', label: `${SIDE_NAMES[1]}胜`, color: 'secondary.main' },
];
const WINNER: Record<Outcome, string> = { attacker: `${SIDE_NAMES[0]}胜`, defensive: `${SIDE_NAMES[1]}胜`, draw: '平局' };

const HeroTable = ({ name, heroes }: { name: string; heroes: HeroSummary[] }) => (
  <Table size="small" aria-label={`${name}武将`} sx={{ '& th, & td': { px: { xs: 0.75, sm: 1.5 } } }}>
    <TableHead>
      <TableRow>
        <TableCell>{name}</TableCell>
        <TableCell align="right">伤害</TableCell>
        <TableCell align="right">治疗</TableCell>
        <TableCell align="right">剩余兵力</TableCell>
        <TableCell align="right">阵亡</TableCell>
      </TableRow>
    </TableHead>
    <TableBody>
      {heroes.map((hero) => (
        <TableRow key={hero.key}>
          <TableCell component="th" scope="row">
            {hero.name}
          </TableCell>
          <TableCell align="right">{whole(hero.damage.mean)}</TableCell>
          <TableCell align="right">{whole(hero.healing)}</TableCell>
          <TableCell align="right">{whole(hero.troops.mean)}</TableCell>
          <TableCell align="right">{percent(hero.dead)}</TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);

const SimulationResult = ({ output }: { output: SimOutput }) => {
  const { summary, sample } = output;
  const chance = summary.calibrated;
  const untriggered = summary.bonds.filter((bond) => !bond.modelled).map((bond) => bond.name);
  return (
    <Box>
      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, mb: 2 }}>
        <Box
          role="img"
          aria-label={OUTCOMES.map(({ key, label }) => `${label} ${percent(chance[key])}`).join('，')}
          sx={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', mb: 1.5 }}
        >
          {OUTCOMES.map(({ key, color }) => (
            <Box key={key} sx={{ width: `${chance[key] * 100}%`, bgcolor: color }} />
          ))}
        </Box>
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, m: 0, textAlign: 'center' }}>
          {OUTCOMES.map(({ key, label }) => (
            <Box key={key}>
              <Typography component="dt" variant="caption" color="text.secondary">
                {label}
              </Typography>
              <Typography component="dd" variant="h5" sx={{ m: 0, fontVariantNumeric: 'tabular-nums' }}>
                {percent(chance[key])}
              </Typography>
            </Box>
          ))}
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, textAlign: 'center' }}>
          模拟 {summary.n} 场，平均 {summary.rounds.toFixed(1)} 回合
        </Typography>
      </Paper>

      <Paper variant="outlined" sx={{ mb: 2, overflow: 'hidden' }}>
        {[0, 1].map((side) => (
          <HeroTable key={side} name={SIDE_NAMES[side]} heroes={summary.heroes.filter((hero) => hero.side === side)} />
        ))}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 1.5, py: 1 }}>
          每场的平均值；阵亡是该武将兵力归零的场次占比。
        </Typography>
      </Paper>

      <Alert severity="info" sx={{ mb: 2 }}>
        {`这是估算，不是游戏里的结算。在 ${ACCURACY.heldOut} 份没有参与拟合的真实战报上：分出胜负的对局猜对胜方 ${percent(ACCURACY.winnerRight)}，每侧总伤害的误差中位数 ${percent(ACCURACY.sideDamageMedianError)}，真实伤害落在模拟范围内的占 ${percent(ACCURACY.sideDamageInBand)}。`}
      </Alert>
      {summary.notes.none.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          这些战法还没有建模，在模拟中不起作用：{summary.notes.none.join('、')}。
        </Alert>
      )}
      {summary.notes.generic.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          这些战法只按描述文字里的伤害、治疗和控制处理，其余效果没有算：{summary.notes.generic.join('、')}。
        </Alert>
      )}
      {untriggered.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          这些缘分是触发类效果，没有计入：{untriggered.join('、')}。
        </Alert>
      )}

      <ResponsiveDisclosure label="一场示例战斗" collapseOn="all-viewports">
        <Paper
          variant="outlined"
          component="section"
          tabIndex={0}
          aria-label={`示例战斗过程：${WINNER[sample.winner]}，${sample.rounds} 回合`}
          sx={{ p: 1.5, maxHeight: '60vh', overflowY: 'auto' }}
        >
          <Typography variant="body2" sx={{ mb: 1 }}>
            结果：{WINNER[sample.winner]}，共 {sample.rounds} 回合。每场的随机结果不同，这只是其中一场。
          </Typography>
          {sample.log.map(({ round, lines }) => (
            <Box key={round} sx={{ mb: 1.5 }}>
              <Typography component="h3" variant="subtitle2">
                {round === 0 ? '战前' : `第 ${round} 回合`}
              </Typography>
              <Box component="ol" sx={{ m: 0, pl: 2.5, typography: 'body2', color: 'text.secondary' }}>
                {lines.map((line, index) => (
                  <Box
                    component="li"
                    key={index}
                    sx={{ color: line.kind === 'launch' || line.kind === 'dead' ? 'text.primary' : undefined, fontWeight: line.kind === 'dead' ? 700 : undefined }}
                  >
                    {line.text}
                  </Box>
                ))}
              </Box>
            </Box>
          ))}
        </Paper>
      </ResponsiveDisclosure>
    </Box>
  );
};

export default SimulationResult;
