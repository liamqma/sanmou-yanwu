import { useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { uiColors } from '../../theme/theme';
import { cardName } from '../../data';
import { SimCard } from './SimTeamCard';
import { RoundPortrait } from './BattleReportDialog';
import type { Distribution, PairResult, PairRun, SideResult, StageResult } from '../../services/simulatorProtocol';

const percent = (value: number) => `${Math.round(value * 1000) / 10}%`;
const whole = (value: number) => Math.round(value).toLocaleString('en-US');
const LOW_RATE = 0.35;

const Meter = ({ value, height = 10, label }: { value: number; height?: number; label: string }) => (
  <Box
    role="meter"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(value * 1000) / 10}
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

const cell = { px: 0.5, py: 0.75, fontSize: 13, fontVariantNumeric: 'tabular-nums' };
const numeric = { ...cell, textAlign: 'right' };
const intro = { fontSize: 13, color: 'text.secondary', lineHeight: 1.65 };

const Estimate = ({ value }: { value: Distribution }) => (
  <TableCell sx={numeric}>
    <Box component="strong" sx={{ fontSize: 15, color: 'primary.dark' }}>{whole(value.mean)}</Box>
    <Box component="span" sx={{ display: 'block', fontSize: 11, color: 'text.secondary' }}>
      {whole(value.p5)}–<wbr />{whole(value.p95)}
    </Box>
  </TableCell>
);

const SideRows = ({ label, result }: { label: string; result: SideResult }) => (
  <>
    <TableRow sx={{ bgcolor: 'action.hover' }} data-testid="simulator-team-row">
      <TableCell component="th" scope="row" sx={{ ...cell, fontWeight: 700 }}>{label}</TableCell>
      <Estimate value={result.damage} />
      <Estimate value={result.healing} />
      <Estimate value={result.troops} />
    </TableRow>
    {result.heroes.map((hero) => (
      <TableRow key={hero.name} data-testid="simulator-hero-row">
        <TableCell sx={cell}>{hero.name}</TableCell>
        <TableCell sx={numeric}>{whole(hero.damage)}</TableCell>
        <TableCell sx={numeric}>{whole(hero.healing)}</TableCell>
        <TableCell sx={numeric}>{whole(hero.troops)}</TableCell>
      </TableRow>
    ))}
  </>
);

const BonusTable = ({ rows }: { rows: StageResult }) => (
  <Box component="details" sx={{ mt: 1.5, ...intro, '& summary': { cursor: 'pointer', fontWeight: 600, color: 'primary.dark' } }}>
    <summary>查看双方增伤和减伤</summary>
    <Table size="small" aria-label="行动开始时的平均增伤和减伤" sx={{ my: 1 }}>
      <TableHead>
        <TableRow>
          <TableCell sx={cell}>状态均值</TableCell>
          {['通用', '兵刃', '谋略'].map((title) => <TableCell key={title} sx={numeric}>{title}</TableCell>)}
        </TableRow>
      </TableHead>
      <TableBody>
        {[rows.mine, rows.theirs].flatMap(({ bonuses }, side) =>
          (['dealt', 'reduction'] as const).map((kind) => (
            <TableRow key={side + kind}>
              <TableCell component="th" scope="row" sx={cell}>
                {side ? '对手' : '我方'}{kind === 'dealt' ? '增伤' : '减伤'}
              </TableCell>
              {[0, 1, 2].map((index) => (
                <TableCell key={index} sx={numeric}>{bonuses ? percent(bonuses[kind][index]) : '—'}</TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
    每名武将每次行动开始时记录一次，按行动次数取平均。增伤为负表示输出降低，减伤为负表示更易受伤。
    各列单独统计，不能直接相加，也不代表实际增减的伤害量。
  </Box>
);

const Notes = ({ notes }: { notes: PairResult['notes'] }) => (
  <Box sx={{ ...intro, mb: 1.5, overflowWrap: 'anywhere', '& p': { m: 0 } }}>
    <p>S{notes.season} · {notes.season < 3 ? '本赛季尚未开放主公缘分' : notes.lords.length ? notes.lords.join('，') : '双方均未激活主公缘分'}。</p>
    {!!notes.none.length && <Box component="p" sx={{ color: 'error.main' }}>未模拟的战法有{notes.none.map(cardName).join('、')}。</Box>}
    {!!notes.omittedBonds.length && <p>{notes.omittedBonds.join('、')}的缘分效果未计入模拟。</p>}
    {!!notes.generic.length && <p>{notes.generic.map(cardName).join('、')}只模拟了部分效果。</p>}
    {!!notes.unseen.length && <p>训练战报中没见过{notes.unseen.map(cardName).join('、')}。</p>}
    {!!notes.unseenRanks.length && (
      <Box component="details" sx={{ my: 0.5, '& summary': { cursor: 'pointer', color: 'primary.dark' } }}>
        <summary>有 {notes.unseenRanks.length} 项品级或战法红度缺少实战样本</summary>
        <p>训练战报里没见过以下配置，效果按现有规则推算。</p>
        <p>{notes.unseenRanks.map(({ name, innate, rank }) =>
          `${innate ? '自带' : '携带'}「${cardName(name)}」${rank} ${innate ? '品' : '红'}`
        ).join('、')}</p>
      </Box>
    )}
    {!!notes.defaults.length && <p>{notes.defaults.length} 位武将使用推荐加点，可点头像调整。</p>}
    <Box component="details" sx={{ mt: 0.5, '& summary': { cursor: 'pointer', color: 'primary.dark' } }}>
      <summary>模拟 1,000 场有多准？</summary>
      <p>历史淘汰赛里，有 1,161 组对阵连续两局的阵容、攻守、品级和红度相同，其中 269 组两局赢家不同。</p>
      <p>多跑几场能缩小模拟胜率的波动。实际加点、赛季规则或未模拟的效果仍可能让胜率偏高或偏低。</p>
    </Box>
  </Box>
);

const comparisonMargin = (before: number[], after: number[]) => {
  const perRole = after.length / 2;
  let variance = 0;
  for (const start of [0, perRole]) {
    const changes = after.slice(start, start + perRole).map((score, i) => score - before[start + i]);
    const mean = changes.reduce((sum, x) => sum + x, 0) / perRole;
    variance += changes.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (perRole - 1) / perRole;
  }
  return 1.96 * Math.sqrt(variance) / 2;
};

const Comparison = ({ previous, result, stage }: {
  previous: PairRun;
  result: PairResult;
  stage: 'first' | 'final';
}) => {
  const change = result.winRate - previous.result.winRate;
  const margin = comparisonMargin(previous.result.scores, result.scores);
  const points = (value: number) => Math.abs(value * 100).toFixed(1);
  const before = previous.result[stage];
  const after = result[stage];
  const heading = stage === 'first' ? '我方首战' : '我方含续战';
  return (
    <SimCard label="与上次方案比较">
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        对手相同，含续战胜率从 {percent(previous.result.winRate)} 到 {percent(result.winRate)}
      </Typography>
      <Typography sx={{ ...intro, mt: 0.5 }}>
        {change === 0 ? '两次胜率相同。' : `本次${change > 0 ? '高' : '低'} ${points(change)} 个百分点。`}
        {Math.abs(change) <= margin
          ? '考虑模拟波动，难分优劣。'
          : '实际差距还受加点和规则误差影响。'}
      </Typography>
      <Typography sx={intro}>按同一批随机种子配对，差值的 95% 抽样误差约为 ±{points(margin)} 个百分点。</Typography>
      <Table size="small" aria-label="同一对手两次模拟对比" sx={{ my: 1 }}>
        <TableHead>
          <TableRow>
            <TableCell sx={cell}>{heading}</TableCell>
            <TableCell sx={numeric}>伤害</TableCell>
            <TableCell sx={numeric}>治疗</TableCell>
            <TableCell sx={numeric}>剩兵</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {[before.mine, after.mine].map((row, i) => (
            <TableRow key={i}>
              <TableCell sx={cell}>{i ? '本次' : '上次'}</TableCell>
              <TableCell sx={numeric}>{whole(row.damage.mean)}</TableCell>
              <TableCell sx={numeric}>{whole(row.healing.mean)}</TableCell>
              <TableCell sx={numeric}>{whole(row.troops.mean)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Box component="details" sx={{ ...intro, '& summary': { cursor: 'pointer', color: 'primary.dark' } }}>
        <summary>上次阵容 · {previous.mine.formation}</summary>
        {previous.mine.heroes.map((h) => (
          <Box key={h.name} sx={{ my: 0.75 }}>
            <strong>{h.name}</strong> {h.red} 红 {h.grade} 品 · {h.spread ? `武智统先 +${h.spread.join('/')}` : '推荐加点'}
            <Box>{h.skills.map((skill, i) => `${cardName(skill)} ${h.carriedRed[i]} 红`).join('、')}</Box>
          </Box>
        ))}
        <Notes notes={previous.result.notes} />
      </Box>
    </SimCard>
  );
};

export const PairResultView = ({
  result,
  previous,
  onSample,
  onBack,
}: {
  result: PairResult;
  previous?: PairRun;
  onSample: () => void;
  onBack: () => void;
}) => {
  const [stage, setStage] = useState<'first' | 'final'>('final');
  const rows = result[stage];
  const { first, final } = result;
  return (
    <Box component="section" aria-label="模拟结果">
      <SimCard label="胜率">
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <BigFigure value={result.winRate} label="我方胜率" />
          <Typography sx={{ ...intro, ml: 'auto' }}>含续战 · 攻守各 {result.battles / 2} 场</Typography>
        </Box>
        <Box sx={{ mt: 1.25, mb: 0.75 }}>
          <Meter value={result.winRate} label="我方胜率" />
        </Box>
        <Box sx={{ ...intro, display: 'flex', justifyContent: 'space-between' }}>
          <span>我方赢 {final.wins} 场</span>
          {final.draws > 0 && <span>平 {final.draws} 场</span>}
          <span>对手赢 {final.losses} 场</span>
        </Box>
        <Typography sx={{ ...intro, mt: 1.5 }}>
          首战 {first.wins} 胜 · {first.draws} 平 · {first.losses} 负，平局按剩余兵力续战。
        </Typography>
        {result.capped > 0 && <Typography sx={intro}>
          其中 {result.capped} 场连平 5 次，按剩兵判胜负，兵力相同各计半胜。
        </Typography>}
        <Typography sx={{ ...intro, mt: 0.5 }}>
          胜率的 95% 抽样区间为 {percent(result.interval[0])}–{percent(result.interval[1])}，只反映重复模拟的波动，未计入规则和阵容误差。
        </Typography>
      </SimCard>
      <SimCard label="战斗统计">
        <ToggleButtonGroup
          fullWidth
          exclusive
          size="small"
          aria-label="统计范围"
          value={stage}
          onChange={(_, value) => { if (value) setStage(value); }}
          sx={{ mb: 1, '& .MuiToggleButton-root': { minHeight: 36, fontWeight: 600 } }}
        >
          <ToggleButton value="first">只看首战</ToggleButton>
          <ToggleButton value="final">含续战</ToggleButton>
        </ToggleButtonGroup>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', ...intro }}>
          <span>平均打 {rows.rounds.toFixed(1)} 回合</span>
          <span>队伍均值下方为单场中间 90% 范围</span>
        </Box>
        <Table size="small" aria-label="平均每场伤害、治疗和剩兵" sx={{ mt: 0.75, tableLayout: 'fixed' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...cell, width: '21%' }}>场均</TableCell>
              <TableCell sx={numeric}>伤害</TableCell>
              <TableCell sx={numeric}>治疗</TableCell>
              <TableCell sx={numeric}>剩兵</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <SideRows label="我方" result={rows.mine} />
            <SideRows label="对手" result={rows.theirs} />
          </TableBody>
        </Table>
        {stage === 'final' && <Typography sx={{ ...intro, mt: 1 }}>伤害和治疗含所有续战，剩兵取最终结算。</Typography>}
        <BonusTable rows={rows} />
      </SimCard>
      {previous && <Comparison previous={previous} result={result} stage={stage} />}
      <Notes notes={result.notes} />
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        <Button variant="outlined" onClick={onSample}>看一场战报</Button>
        <Button variant="outlined" onClick={onBack}>改阵容再试</Button>
      </Box>
    </Box>
  );
};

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
            对 {rows.length} 支常见队伍，每支按用它的玩家各自的配法取平均。每种配法快速模拟 120 场。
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
            点一行用代表配法模拟 1,000 场，查看明细和战报
          </Typography>
        </SimCard>
      )}
      <Button variant="outlined" fullWidth onClick={onBack}>
        改阵容再试
      </Button>
    </Box>
  );
};

export interface CommonTeamHero {
  name: string;
  skills: string[];
}

export const CommonTeamDialog = ({
  open,
  teams,
  onPick,
  onClose,
}: {
  open: boolean;
  teams: CommonTeamHero[][];
  onPick: (index: number) => void;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
    <DialogTitle>从常见队伍里选</DialogTitle>
    <DialogContent sx={{ px: { xs: 1.5, sm: 3 } }}>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {teams.map((heroes, index) => {
          const names = heroes.map((hero) => hero.name);
          return (
            <Box component="li" key={names.join()} sx={{ borderTop: index ? '1px dashed' : 0, borderColor: 'divider' }}>
              <ButtonBase
                aria-label={names.join(' · ')}
                onClick={() => onPick(index)}
                sx={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75, py: 1.25, borderRadius: '8px', alignItems: 'start' }}
              >
                {heroes.map((hero) => (
                  <Box key={hero.name} data-testid="common-team-hero" sx={{ display: 'grid', justifyItems: 'center', gap: 0.25, minWidth: 0, textAlign: 'center' }}>
                    <RoundPortrait name={hero.name} side={1} size={36} />
                    <Box component="span" sx={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                      {hero.name}
                    </Box>
                    {hero.skills.map((skill) => (
                      <Box key={skill} component="span" data-testid="common-team-skill" sx={{ fontSize: 11, lineHeight: 1.35, color: 'text.secondary', overflowWrap: 'anywhere' }}>
                        {cardName(skill)}
                      </Box>
                    ))}
                  </Box>
                ))}
              </ButtonBase>
            </Box>
          );
        })}
      </Box>
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>取消</Button>
    </DialogActions>
  </Dialog>
);
