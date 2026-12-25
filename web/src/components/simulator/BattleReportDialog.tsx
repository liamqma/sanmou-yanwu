import { useRef, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Dialog,
  DialogTitle,
  FormControlLabel,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GameCardArt from '../common/GameCardArt';
import { cardName } from '../../data';
import { GAME_CARD_FALLBACK, getGameAsset } from '../../gameAssets';
import { uiColors } from '../../theme/theme';
import { FormationDots, type Formation } from './SimTeamCard';
import type { BattleReportView } from '../../services/simulatorProtocol';
import type { HeroRef, ReportHero, ReportLine, ReportSide, ReportTurn } from '../../../../sim/engine/lineup.mjs';

const SIDE_NAMES = ['我方', '对手'];
const SIDE_TONES = ['mine', 'theirs'] as const;
const INK = [uiColors.jade[700], uiColors.seal[600]];
const TINT = [uiColors.jade[50], uiColors.seal[50]];
const EDGE = [uiColors.jade[300], uiColors.seal[300]];
const BAR = [uiColors.jade[500], uiColors.seal[400]];
const NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const OUTCOME_MARK = { win: '胜', loss: '败', draw: '平' };
const TABS = ['战果', '统计', '详情'] as const;
const LAUNCHED_TYPES = new Set(['主动', '追击']);

const whole = (value: number) => Math.round(value).toLocaleString('en-US');
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const TroopBar = ({ value, total, side, testId, height = 6 }: { value: number; total: number; side: number | null; testId: string; height?: number }) => (
  <Box>
    <Box sx={{ height, borderRadius: height / 2, bgcolor: uiColors.neutral[200], overflow: 'hidden' }}>
      <Box sx={{ width: `${total ? (100 * value) / total : 0}%`, height: '100%', bgcolor: side === null ? uiColors.neutral[400] : BAR[side] }} />
    </Box>
    <Typography
      data-testid={testId}
      sx={{ fontSize: 11, lineHeight: 1.6, textAlign: 'center', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
    >
      {value}/{total}
    </Typography>
  </Box>
);

export const RoundPortrait = ({ name, side, size = 28 }: { name: string; side: number; size?: number }) => (
  <Box
    component="img"
    src={getGameAsset(name, 'hero')?.path ?? GAME_CARD_FALLBACK}
    alt=""
    loading="lazy"
    sx={{
      width: size,
      height: size,
      flex: 'none',
      borderRadius: '50%',
      objectFit: 'cover',
      objectPosition: '50% 14%',
      border: '1.5px solid',
      borderColor: EDGE[side],
      bgcolor: TINT[side],
    }}
  />
);

const HeroColumn = ({ hero, side }: { hero: ReportHero; side: number }) => (
  <Box data-testid="report-hero" sx={{ minWidth: 0 }}>
    <Box sx={{ width: { xs: '78%', sm: '64%' }, mx: 'auto' }}>
      <GameCardArt name={hero.name} kind="hero" disabled={hero.troops <= 0} testIdPrefix="report-card" />
    </Box>
    <Typography sx={{ mt: 0.5, fontSize: 13, fontWeight: 700, textAlign: 'center', color: hero.troops > 0 ? 'text.primary' : 'text.disabled' }}>
      {hero.name}
    </Typography>
    <TroopBar value={hero.troops} total={hero.start} side={hero.troops > 0 ? side : null} testId="report-troops" />
    {hero.transfer !== 0 && (
      <Typography sx={{ fontSize: 11, color: 'text.secondary', textAlign: 'center' }}>
        开局{hero.transfer > 0 ? '转入' : '转出'} {whole(Math.abs(hero.transfer))}
      </Typography>
    )}
    <Box sx={{ display: 'grid', gap: 0.5, mt: 0.25 }}>
      {hero.skills.map((skill) => (
        <Box
          key={skill.name}
          data-testid="report-skill"
          sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: 0.5, alignItems: 'start', px: 0.5, py: 0.25, borderRadius: '4px', bgcolor: uiColors.neutral[50], fontSize: 11, lineHeight: 1.45 }}
        >
          <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
            {skill.granted && '临时·'}{cardName(skill.name)}
          </Box>
          {(skill.launches > 0 || LAUNCHED_TYPES.has(skill.type ?? '')) && (
            <Box component="span" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
              ×{skill.launches}
            </Box>
          )}
          {skill.damage > 0 && (
            <Box component="span" sx={{ gridColumn: '1 / -1', color: 'error.main', fontVariantNumeric: 'tabular-nums' }}>
              伤害 {whole(skill.damage)}
            </Box>
          )}
          {skill.healing > 0 && (
            <Box component="span" sx={{ gridColumn: '1 / -1', color: 'success.dark', fontVariantNumeric: 'tabular-nums' }}>
              治疗 {whole(skill.healing)}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  </Box>
);

const SideLine = ({ data, side, formations }: { data: ReportSide; side: number; formations: Formation[] }) => {
  const formation = formations.find((item) => item.name === data.formation);
  const troops = sum(data.heroes.map((hero) => hero.troops));
  const start = sum(data.heroes.map((hero) => hero.start));
  return (
    <Box
      data-testid="report-side"
      sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', columnGap: 1, px: 1, py: 0.75, my: 1, borderRadius: '8px', bgcolor: TINT[side], border: '1px solid', borderColor: EDGE[side] }}
    >
      <Box>
        <Typography sx={{ fontWeight: 700, fontSize: 14, color: INK[side] }}>{SIDE_NAMES[side]}</Typography>
        <Typography component="div" sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>
          {data.formation}
          {formation && <FormationDots formation={formation} tone={SIDE_TONES[side]} />}
        </Typography>
      </Box>
      <TroopBar value={troops} total={start} side={side} testId="report-side-troops" height={8} />
      <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        损失 {whole(start - troops)}
      </Typography>
    </Box>
  );
};

const Heroes = ({ data, side }: { data: ReportSide; side: number }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: { xs: 0.75, sm: 1.25 } }}>
    {data.heroes.map((hero, slot) => (
      <HeroColumn key={slot} hero={hero} side={side} />
    ))}
  </Box>
);

const ResultTab = ({ report, formations }: { report: BattleReportView; formations: Formation[] }) => (
  <Box>
    <Heroes data={report.sides[0]} side={0} />
    <SideLine data={report.sides[0]} side={0} formations={formations} />
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, my: 0.5 }}>
      <Typography
        data-testid="report-outcome"
        sx={{
          fontFamily: '"Songti SC", STSong, Georgia, serif',
          fontSize: 44,
          fontWeight: 800,
          lineHeight: 1,
          color: report.outcome === 'win' ? INK[0] : report.outcome === 'loss' ? INK[1] : 'text.secondary',
        }}
      >
        {OUTCOME_MARK[report.outcome]}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        打了 {report.rounds} 回合
      </Typography>
    </Box>
    <SideLine data={report.sides[1]} side={1} formations={formations} />
    <Heroes data={report.sides[1]} side={1} />
  </Box>
);

const STAT_COLUMNS: { label: string; value: (hero: ReportHero) => number }[] = [
  { label: '总杀敌', value: (hero) => hero.damage },
  { label: '损失兵力', value: (hero) => hero.start - hero.troops },
  { label: '总治疗', value: (hero) => hero.healing },
  { label: '战法杀敌', value: (hero) => hero.skillDamage },
  { label: '普攻杀敌', value: (hero) => hero.normalDamage },
];

const StatsTab = ({ report }: { report: BattleReportView }) => {
  const cell = { px: 1, py: 0.75, fontSize: 13, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const;
  const sticky = { position: 'sticky', left: 0, zIndex: 1 } as const;
  return (
    <Box sx={{ overflowX: 'auto', overscrollBehaviorX: 'contain', border: '1px solid', borderColor: 'divider', borderRadius: '8px' }}>
      <Table size="small" sx={{ minWidth: 520 }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ ...cell, ...sticky, bgcolor: 'background.paper', fontWeight: 700, color: 'text.secondary' }}>武将</TableCell>
            {STAT_COLUMNS.map((column) => (
              <TableCell key={column.label} align="right" sx={{ ...cell, fontWeight: 700, color: 'text.secondary' }}>
                {column.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {report.sides.flatMap((data, side) =>
            data.heroes.map((hero, slot) => (
              <TableRow key={`${side}-${slot}`} data-testid="report-stat-row" sx={{ bgcolor: TINT[side] }}>
                <TableCell component="th" scope="row" sx={{ ...cell, ...sticky, bgcolor: TINT[side] }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <RoundPortrait name={hero.name} side={side} />
                    <Box component="span" sx={{ fontWeight: 700, color: INK[side] }}>
                      {hero.name}
                    </Box>
                  </Box>
                </TableCell>
                {STAT_COLUMNS.map((column) => (
                  <TableCell key={column.label} align="right" sx={cell}>
                    {whole(column.value(hero))}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </Box>
  );
};

const LineRow = styled('div')({ fontSize: 13, lineHeight: 1.7, overflowWrap: 'anywhere' });
const MineName = styled('span')({ color: uiColors.jade[700], fontWeight: 600 });
const TheirName = styled('span')({ color: uiColors.seal[600], fontWeight: 600 });
const SkillName = styled('span')({ fontWeight: 700 });
const Loss = styled('span')({ color: uiColors.seal[500], fontVariantNumeric: 'tabular-nums' });
const Gain = styled('span')(({ theme }) => ({ color: theme.palette.success.dark, fontVariantNumeric: 'tabular-nums' }));

interface Names {
  heroes: string[][];
  skills: ReadonlySet<string>;
}

const heroName = (names: Names, ref?: HeroRef | null) => {
  if (!ref) return '[?]';
  const Name = ref.side === 0 ? MineName : TheirName;
  return <Name>[{names.heroes[ref.side][ref.slot] ?? '?'}]</Name>;
};

const skillName = (skill?: string) => <SkillName>【{cardName(skill ?? '战法')}】</SkillName>;

const lineContent = (line: ReportLine, names: Names): ReactNode => {
  const actor = heroName(names, line.actor);
  const target = heroName(names, line.target);
  switch (line.kind) {
    case 'transferIn':
    case 'transferOut':
      return <>{actor}{line.kind === 'transferIn' ? '转入' : '转出'} {whole(line.amount ?? 0)} 兵力，现有 {whole(line.left ?? 0)}</>;
    case 'grant':
      return <>{actor}向{target}传授{skillName(line.skill)}</>;
    case 'act':
      return <>{actor}开始行动</>;
    case 'launch':
      return <>{actor}发动战法{skillName(line.skill)}</>;
    case 'effect':
      return <>{actor}执行来自{skillName(line.skill)}的效果</>;
    case 'prepare':
      return <>{actor}开始准备战法{skillName(line.skill)}</>;
    case 'attack':
      return <>{actor}对{target}发动普通攻击</>;
    case 'counter':
      return <>{actor}反击{target}</>;
    case 'double':
      return <>{actor}触发连击</>;
    case 'loss':
      return (
        <>
          {target}损失了兵力<Loss>{line.amount}</Loss>
          {line.crit ? '（会心）' : ''}
        </>
      );
    case 'heal':
      return (
        <>
          {target}恢复了兵力<Gain>{line.amount}</Gain>
          {line.skill && !names.skills.has(line.skill) ? `（${cardName(line.skill)}）` : ''}
        </>
      );
    case 'evade':
      return <>{target}规避了伤害</>;
    case 'resist':
      return <>{target}抵御了部分伤害</>;
    case 'cover':
      return <>{actor}替{target}承受伤害</>;
    case 'share':
      return <>{actor}分担了伤害</>;
    case 'zero':
      return <>{target}兵力归0</>;
    default:
      return null;
  }
};

const Lines = ({ lines, names }: { lines: ReportLine[]; names: Names }) => (
  <>
    {lines.map((line, index) => (
      <LineRow key={index} data-testid="report-line" style={{ paddingLeft: `${line.indent * 14}px` }}>
        {lineContent(line, names)}
      </LineRow>
    ))}
  </>
);

const Block = ({ side, children }: { side: number | null; children: ReactNode }) => (
  <Box
    data-testid="report-block"
    sx={{
      mb: 0.75,
      px: 1,
      py: 0.5,
      borderRadius: '6px',
      borderLeft: '3px solid',
      borderColor: side === null ? uiColors.neutral[300] : EDGE[side],
      bgcolor: side === null ? uiColors.neutral[50] : TINT[side],
    }}
  >
    {children}
  </Box>
);

const Chip = ({ children }: { children: ReactNode }) => (
  <Typography component="span" sx={{ display: 'inline-block', px: 0.75, mb: 0.25, borderRadius: '4px', fontSize: 12, fontWeight: 700, bgcolor: 'rgba(255,253,248,.8)', border: '1px solid', borderColor: 'divider' }}>
    {children}
  </Typography>
);

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <Typography component="h3" sx={{ textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'text.secondary', letterSpacing: '0.12em', my: 0.75 }}>
    · {children} ·
  </Typography>
);

const sectionLabel = (round: number) => (round ? `第${NUMERALS[round] ?? round}回合` : '列队布阵');

const finalLine = (report: BattleReportView) =>
  report.outcome === 'win'
    ? '对手全部武将兵力为0，无法再战，我方胜利！'
    : report.outcome === 'loss'
      ? '我方全部武将兵力为0，无法再战，对手胜利！'
      : `打满 ${report.rounds} 回合未分胜负，平局。`;

interface DetailProps {
  report: BattleReportView;
  folded: (key: string) => boolean;
  onFold: (key: string) => void;
  sectionRef: (round: number, node: HTMLElement | null) => void;
}

const TurnBlock = ({ turn, names, open, onFold }: { turn: ReportTurn; names: Names; open: boolean; onFold: () => void }) => {
  if (!turn.actor) {
    return (
      <Block side={null}>
        <Lines lines={turn.lines} names={names} />
      </Block>
    );
  }
  const label = `${names.heroes[turn.actor.side][turn.actor.slot]}行动回合`;
  return (
    <Block side={turn.actor.side}>
      <ButtonBase
        data-testid="report-turn-chip"
        aria-expanded={open}
        onClick={onFold}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, px: 0.75, mb: 0.25, borderRadius: '4px', fontSize: 12, fontWeight: 700, bgcolor: 'rgba(255,253,248,.8)', border: '1px solid', borderColor: 'divider' }}
      >
        {label}
        <ExpandMoreIcon sx={{ fontSize: 16, transform: open ? 'none' : 'rotate(-90deg)' }} />
      </ButtonBase>
      {open && <Lines lines={turn.lines} names={names} />}
    </Block>
  );
};

const DetailTab = ({ report, folded, onFold, sectionRef }: DetailProps) => {
  const names: Names = {
    heroes: report.sides.map((data) => data.heroes.map((hero) => hero.name)),
    skills: new Set(report.sides.flatMap((data) => data.heroes.flatMap((hero) => hero.skills.map((skill) => skill.name)))),
  };
  const setup = report.log.find((round) => round.round === 0);
  const setupLines = setup?.turns.flatMap((turn) => turn.lines) ?? [];
  const played = report.log.filter((round) => round.round > 0);
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box aria-hidden="true" sx={{ display: 'flex', gap: 2, mb: 0.75, fontSize: 12, color: 'text.secondary' }}>
        {SIDE_NAMES.map((name, side) => (
          <Box key={name} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: TINT[side], border: '1px solid', borderColor: EDGE[side] }} />
            {name}
          </Box>
        ))}
      </Box>
      <Box component="section" aria-label="列队布阵" ref={(node: HTMLElement | null) => sectionRef(0, node)}>
        <SectionTitle>列队布阵</SectionTitle>
        {report.sides.map((data, side) => (
          <Block key={side} side={side}>
            <Chip>阵型</Chip>
            <LineRow>
              {heroName(names, { side: side as HeroRef['side'], slot: 0 })}队获得【阵型——{data.formation}】强化效果
            </LineRow>
          </Block>
        ))}
        {[0, 1].map((side) => {
          const lines = setupLines.filter((line) => line.actor?.side === side);
          return (
            lines.length > 0 && (
              <Block key={`skills-${side}`} side={side}>
                <Chip>战法</Chip>
                <Lines lines={lines} names={names} />
              </Block>
            )
          );
        })}
        {setupLines.some((line) => !line.actor) && (
          <Block side={null}>
            <Lines lines={setupLines.filter((line) => !line.actor)} names={names} />
          </Block>
        )}
      </Box>
      {played.map((round, index) => (
        <Box key={round.round} component="section" aria-label={sectionLabel(round.round)} ref={(node: HTMLElement | null) => sectionRef(round.round, node)}>
          <SectionTitle>{sectionLabel(round.round)}</SectionTitle>
          {round.turns.map((turn, at) => {
            const key = `${round.round}-${at}`;
            return <TurnBlock key={key} turn={turn} names={names} open={!folded(key)} onFold={() => onFold(key)} />;
          })}
          {index === played.length - 1 && (
            <Box data-testid="report-final" sx={{ px: 1, py: 0.75, borderRadius: '6px', bgcolor: uiColors.neutral[100], fontSize: 13, fontWeight: 600 }}>
              {finalLine(report)}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
};

interface BattleReportDialogProps {
  open: boolean;
  report: BattleReportView | null;
  busy: boolean;
  formations: Formation[];
  onAnother: () => void;
  onClose: () => void;
}

const BattleReportDialog = ({ open, report, busy, formations, onAnother, onClose }: BattleReportDialogProps) => {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [tab, setTab] = useState<(typeof TABS)[number]>('战果');
  const [allFolded, setAllFolded] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [current, setCurrent] = useState(0);
  const [shown, setShown] = useState<BattleReportView | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const sections = useRef(new Map<number, HTMLElement>());
  const pinned = useRef(false);

  if (report !== shown) {
    setShown(report);
    setOverrides({});
    setCurrent(0);
  }

  const folded = (key: string) => overrides[key] ?? allFolded;
  const fold = (key: string) => setOverrides((items) => ({ ...items, [key]: !(items[key] ?? allFolded) }));

  const sectionRef = (round: number, node: HTMLElement | null) => {
    if (node) sections.current.set(round, node);
    else sections.current.delete(round);
  };

  const jump = (round: number) => {
    const box = scroller.current;
    const node = sections.current.get(round);
    if (!box || !node) return;
    pinned.current = true;
    box.scrollTo({ top: node.offsetTop });
    setCurrent(round);
  };

  const release = () => {
    pinned.current = false;
  };

  const track = () => {
    const box = scroller.current;
    if (!box || tab !== '详情' || pinned.current) return;
    let reading = 0;
    for (const [round, node] of [...sections.current].sort((a, b) => a[0] - b[0])) {
      if (node.offsetTop <= box.scrollTop + 12) reading = round;
    }
    if (reading !== current) setCurrent(reading);
  };

  const rounds = report ? report.log.filter((round) => round.round > 0).map((round) => round.round) : [];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen={phone}
      maxWidth="sm"
      fullWidth
      aria-labelledby="battle-report-title"
      slotProps={{ paper: { sx: { display: 'flex', flexDirection: 'column', height: phone ? '100%' : 'min(860px, calc(100% - 64px))' } } }}
    >
      <DialogTitle id="battle-report-title" sx={{ py: 1.25 }}>
        战报
        <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1.5 }}>
          首战示例 · 不含续战
        </Typography>
      </DialogTitle>
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider' }}>
        {report && tab === '详情' && (
          <Box
            component="nav"
            aria-label="回合"
            sx={{ flex: 'none', width: 44, py: 1, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 0.25, borderRight: '1px solid', borderColor: 'divider', bgcolor: uiColors.neutral[50], overflowY: 'auto' }}
          >
            {[0, ...rounds].map((round) => (
              <ButtonBase
                key={round}
                aria-current={current === round ? 'true' : undefined}
                onClick={() => jump(round)}
                sx={{
                  minHeight: 36,
                  fontSize: 13,
                  fontWeight: current === round ? 700 : 400,
                  color: current === round ? 'primary.dark' : 'text.secondary',
                  borderLeft: '3px solid',
                  borderColor: current === round ? 'primary.main' : 'transparent',
                  bgcolor: current === round ? 'action.hover' : 'transparent',
                }}
              >
                {round ? NUMERALS[round] ?? round : '布阵'}
              </ButtonBase>
            ))}
          </Box>
        )}
        <Box
          ref={scroller}
          role="tabpanel"
          aria-label={tab}
          onScroll={track}
          onWheel={release}
          onTouchStart={release}
          onKeyDown={release}
          onPointerDown={release}
          sx={{ position: 'relative', flex: 1, minWidth: 0, overflowY: 'auto', overscrollBehavior: 'contain', p: { xs: 1, sm: 1.5 } }}
        >
          {!report ? (
            <Typography variant="body2" color="text.secondary" role="status">
              正在生成战报…
            </Typography>
          ) : tab === '战果' ? (
            <ResultTab report={report} formations={formations} />
          ) : tab === '统计' ? (
            <StatsTab report={report} />
          ) : (
            <DetailTab report={report} folded={folded} onFold={fold} sectionRef={sectionRef} />
          )}
        </Box>
      </Box>
      {report && tab === '详情' && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={allFolded}
                onChange={(event) => {
                  setAllFolded(event.target.checked);
                  setOverrides({});
                }}
              />
            }
            label="全部折叠"
            slotProps={{ typography: { fontSize: 13 } }}
          />
        </Box>
      )}
      <Tabs
        value={tab}
        onChange={(_, value: (typeof TABS)[number]) => {
          setTab(value);
          scroller.current?.scrollTo({ top: 0 });
          setCurrent(0);
        }}
        variant="fullWidth"
        aria-label="战报内容"
        sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44, fontWeight: 700 } }}
      >
        {TABS.map((name) => (
          <Tab key={name} value={name} label={name} />
        ))}
      </Tabs>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, px: 1.5, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
        {report && (
          <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto', alignSelf: 'center' }}>
            第 {report.sample} 场 · 我方{report.attacking ? '进攻' : '防守'}
          </Typography>
        )}
        <Button onClick={onAnother} disabled={busy}>
          再看一场
        </Button>
        <Button onClick={onClose}>关闭</Button>
      </Box>
    </Dialog>
  );
};

export default BattleReportDialog;
