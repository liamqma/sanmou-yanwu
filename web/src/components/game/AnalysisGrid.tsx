import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Box, Button, ButtonBase, Chip, Collapse, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import StarIcon from '@mui/icons-material/Star';
import type { UnknownCards } from '../../services/lineupProtocol';
import type { CurrentRoundInputs, OptionAnalysis, RoundType, SetName } from '../../types/game';
import type { PreferencePrediction } from '../../types/telemetryData';
import { normalizePreferenceForDisplay } from '../../services/preferenceModel';
import { brandFont } from '../../theme/theme';
import CardSearch from '../common/CardSearch';
import GameCardArt from '../common/GameCardArt';

interface AnalysisGridProps {
  sets: CurrentRoundInputs;
  /** The best lineup the model finds with each set added to the pool. */
  analysis?: OptionAnalysis[];
  /** Offered or owned cards the model has never seen. */
  unknown?: UnknownCards;
  /** How often players pick each set; shown beside the verdict, never part of it. */
  preference?: PreferencePrediction | null;
  selectedIndex: number | null;
  recommendedIndex?: number;
  onSelectSet: (index: number) => void;
  roundType: RoundType;
  availableItems?: string[];
  onUpdateSet?: (setName: SetName, items: string[]) => void;
  itemsPerSet?: number;
  actions?: ReactNode;
  /** Put the keyboard in the search box when the round opens (not on touch screens). */
  focusSearch?: boolean;
}

const SET_NAMES: SetName[] = ['set1', 'set2', 'set3'];
const TEAM_NAMES = ['队伍一', '队伍二', '队伍三'];
const teamScore = (strength: number | null): string =>
  strength === null ? '—' : String(Math.round(strength * 100));
const pill = {
  display: 'inline-flex',
  gap: 0.5,
  px: 1,
  borderRadius: '999px',
  bgcolor: 'action.hover',
  color: 'text.secondary',
  fontSize: 12,
  lineHeight: '22px',
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
  '& b': { color: 'text.primary', fontWeight: 700 },
} as const;
/** A gap below this rounds to 0.0 and is shown as a tie with the best set. */
const TIE = 0.05;

/**
 * The round's three offered sets: one search box fills them in turn, and each
 * set shows the model's verdict and the lineup it leads to.
 */
const AnalysisGrid = ({
  sets,
  analysis,
  unknown,
  preference = null,
  selectedIndex,
  recommendedIndex,
  onSelectSet,
  roundType,
  availableItems = [],
  onUpdateSet,
  itemsPerSet = 3,
  actions,
  focusSearch = false,
}: AnalysisGridProps) => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const lineupId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  /** The set the player tapped; otherwise picks go to the first set with room. */
  const [preferred, setPreferred] = useState<number | null>(null);
  const [lineupOpen, setLineupOpen] = useState<Record<number, boolean>>({});
  useEffect(() => {
    if (focusSearch && window.matchMedia?.('(pointer: fine)').matches) searchRef.current?.focus();
  }, [focusSearch]);

  const isHero = roundType === 'hero';
  const kind = isHero ? 'hero' : 'tactic';
  const noun = isHero ? '武将' : '战法';
  const unknownItems = new Set(isHero ? unknown?.heroes : unknown?.skills);
  const items = SET_NAMES.map((name) => sets[name] || []);
  const offered = items.flat();
  const playerShares = preference && normalizePreferenceForDisplay(preference.probabilities, 100);
  const firstOpen = items.findIndex((set) => set.length < itemsPerSet);
  const target =
    preferred !== null && items[preferred].length < itemsPerSet ? preferred : firstOpen;

  const update = (index: number, next: string[]) => onUpdateSet?.(SET_NAMES[index], next);
  const handlePick = (item: string) => {
    if (target < 0 || offered.includes(item)) return;
    update(target, [...items[target], item]);
  };
  const aim = (index: number) => {
    setPreferred(index);
    searchRef.current?.focus();
  };

  /** The three teams the model would field with this set, the set's own cards in bold. */
  const renderLineup = (option: OptionAnalysis, own: string[]) => {
    const mark = (name: string) => (own.includes(name) ? <strong key={name}>{name}</strong> : name);
    return (
      <Box data-testid="option-lineup" sx={{ display: 'grid', gap: 0.75, pt: 0.5 }}>
        {option.teams.map((team, t) => (
          <Box key={TEAM_NAMES[t]}>
            <Typography variant="caption" component="div" color="text.secondary" sx={{ fontWeight: 700 }}>
              {TEAM_NAMES[t]}
              {team.strength !== null && ` · 评分 ${teamScore(team.strength)}`}
            </Typography>
            <Typography variant="caption" component="div" sx={{ '& strong': { color: 'error.dark' } }}>
              {team.heroes.every((hero) => !hero)
                ? '空'
                : team.heroes.map((hero, slot) => {
                    if (!hero) return null;
                    const skills = team.skills.slice(2 * slot, 2 * slot + 2).filter(Boolean);
                    return (
                      <Box component="span" key={hero} sx={{ display: 'block' }}>
                        {mark(hero)}
                        {skills.length > 0 && '（'}
                        {skills.map((skill, k) => (
                          <span key={skill}>
                            {k > 0 && '、'}
                            {mark(skill)}
                          </span>
                        ))}
                        {skills.length > 0 && '）'}
                      </Box>
                    );
                  })}
            </Typography>
          </Box>
        ))}
      </Box>
    );
  };

  const renderSet = (index: number) => {
    const own = items[index];
    const option = analysis?.find((candidate) => candidate.set_index === index);
    const isSelected = selectedIndex === index;
    const isRecommended = recommendedIndex === index;
    const isTarget = Boolean(onUpdateSet) && target === index;
    const unseen = own.filter((item) => unknownItems.has(item));
    const open = !isMobile || (lineupOpen[index] ?? isRecommended);

    return (
      <Box
        component="article"
        key={SET_NAMES[index]}
        data-testid="analysis-set-card"
        data-ai-recommended={isRecommended ? 'true' : undefined}
        sx={{
          minWidth: 0,
          p: 1.25,
          display: 'grid',
          // A phone lays a set out as a row; anything wider stands the three sets side by side.
          gridTemplateColumns: { xs: 'minmax(0, min(55%, 200px)) minmax(0, 1fr)', sm: 'minmax(0, 1fr)' },
          gridTemplateAreas: {
            xs: '"head action" "cards verdict" "details details"',
            sm: '"head" "cards" "verdict" "details" "action"',
          },
          gridTemplateRows: { sm: 'auto auto auto 1fr auto' },
          columnGap: 1.25,
          rowGap: 0.75,
          border: '1.5px solid',
          borderColor: isSelected ? 'primary.main' : isRecommended ? 'error.main' : 'divider',
          borderRadius: '12px',
          bgcolor: isSelected ? 'action.selected' : 'background.paper',
        }}
      >
        <Box sx={{ gridArea: 'head', display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 32, minWidth: 0 }}>
          <Typography component="h3" variant="h3" sx={{ whiteSpace: 'nowrap' }}>
            第 {index + 1} 组{' '}
            <Typography component="span" variant="caption" color="text.secondary">
              ({own.length}/{itemsPerSet})
            </Typography>
          </Typography>
          {isRecommended && (
            <Chip icon={<StarIcon />} label="推荐" color="error" size="small" sx={{ height: 22 }} />
          )}
        </Box>

        <Box
          data-testid="game-card-list"
          data-card-layout="portrait-grid"
          sx={{
            gridArea: 'cards',
            minWidth: 0,
            display: 'grid',
            gridTemplateColumns: `repeat(${itemsPerSet}, minmax(0, 1fr))`,
            gap: 0.75,
            maxWidth: { sm: 260 },
            width: '100%',
            justifySelf: 'center',
          }}
        >
          {own.map((item) => (
            <GameCardArt
              key={item}
              name={item}
              kind={kind}
              onRemove={onUpdateSet ? () => update(index, own.filter((other) => other !== item)) : undefined}
            />
          ))}
          {Array.from({ length: Math.max(0, itemsPerSet - own.length) }, (_, empty) => {
            const next = isTarget && empty === 0;
            return (
              <ButtonBase
                key={`empty-${empty}`}
                aria-label={`第 ${index + 1} 组空位`}
                disabled={!onUpdateSet}
                onClick={() => aim(index)}
                sx={{
                  aspectRatio: '160 / 248',
                  border: '1.5px dashed',
                  borderColor: next ? 'primary.main' : 'divider',
                  borderRadius: '6px',
                  bgcolor: next ? 'action.hover' : 'transparent',
                  color: next ? 'primary.main' : 'text.disabled',
                  fontSize: 22,
                  '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                }}
              >
                ＋
              </ButtonBase>
            );
          })}
        </Box>

        <Box sx={{ gridArea: 'verdict', alignSelf: 'center', minWidth: 0, textAlign: { sm: 'center' } }}>
          {option && (
            <>
              <Typography
                component="p"
                data-testid={`option-score-${index}`}
                sx={{
                  fontFamily: option.gap > -TIE ? brandFont : undefined,
                  fontSize: option.gap > -TIE ? 22 : 20,
                  fontWeight: 800,
                  lineHeight: 1.2,
                  color: option.gap > -TIE ? 'error.main' : 'text.primary',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {option.gap > -TIE ? (
                  // Stamped like a seal.
                  <Box
                    component="span"
                    sx={{
                      display: 'inline-block',
                      px: 0.75,
                      border: '2px solid',
                      borderRadius: '6px',
                      lineHeight: 1.3,
                      transform: 'rotate(-4deg)',
                    }}
                  >
                    最优
                  </Box>
                ) : (
                  <>
                    <Typography component="span" color="text.secondary" sx={{ mr: 0.5, fontSize: 12 }}>
                      比最优低
                    </Typography>
                    {Math.abs(option.gap).toFixed(1)}
                  </>
                )}
              </Typography>
              <Box sx={{ mt: 0.75, display: 'flex', flexWrap: 'wrap', gap: 0.5, justifyContent: { sm: 'center' } }}>
                <Box component="span" data-testid={`option-strengths-${index}`} sx={pill}>
                  评分 <b>{option.teams.map((team) => teamScore(team.strength)).join(' · ')}</b>
                </Box>
                {playerShares && (
                  <Box component="span" data-testid={`option-preference-${index}`} sx={pill}>
                    玩家选择 <b>{Math.round(playerShares[index] * 100)}%</b>
                  </Box>
                )}
              </Box>
            </>
          )}
        </Box>

        <Box sx={{ gridArea: 'details', minWidth: 0 }}>
          {unseen.length > 0 && (
            <Typography variant="caption" color="text.secondary" data-testid="option-unknown-cards" sx={{ display: 'block' }}>
              模型没见过{unseen.join('、')}，按未知卡估算
            </Typography>
          )}
          {option && (
            <>
              {isMobile && (
                <ButtonBase
                  aria-expanded={open}
                  aria-controls={`${lineupId}-${index}`}
                  aria-label={`${open ? '收起' : '展开'}第${index + 1}组选后阵容`}
                  onClick={() => setLineupOpen((current) => ({ ...current, [index]: !open }))}
                  sx={{
                    minHeight: 32,
                    px: 0.5,
                    ml: -0.5,
                    borderRadius: '6px',
                    color: 'primary.dark',
                    fontSize: 13,
                    fontWeight: 700,
                    '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main' },
                  }}
                >
                  选后阵容
                  {open ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                </ButtonBase>
              )}
              <Collapse in={open} timeout="auto">
                <Box id={`${lineupId}-${index}`}>{renderLineup(option, own)}</Box>
              </Collapse>
            </>
          )}
        </Box>

        {option && (
          <Button
            variant={isSelected ? 'contained' : 'outlined'}
            color="primary"
            size="small"
            onClick={() => onSelectSet(index)}
            startIcon={isSelected ? <CheckCircleIcon /> : undefined}
            sx={{ gridArea: 'action', minHeight: { xs: 32, sm: 40 }, alignSelf: 'center' }}
          >
            {isSelected ? '已选' : '选择本组'}
          </Button>
        )}
      </Box>
    );
  };

  return (
    <Box component="section" aria-label="本轮三组选项" sx={{ minWidth: 0 }}>
      <Box sx={{ mb: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 40 }}>
        <Typography id="round-options-title" component="h2" variant="h2">
          本轮三选一
        </Typography>
        {actions && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>{actions}</Box>}
      </Box>

      {onUpdateSet && target >= 0 && (
        <Box sx={{ mb: 1 }}>
          <CardSearch
            items={availableItems.filter((item) => !offered.includes(item))}
            kind={kind}
            onPick={handlePick}
            label={`输入${noun}名或拼音搜索${noun}`}
            placeholder="名字、拼音或首字母"
            inputRef={searchRef}
            target={
              (
                <Box
                  component="span"
                  sx={{
                    flex: 'none',
                    px: 0.75,
                    borderRadius: '6px',
                    color: 'primary.dark',
                    bgcolor: 'primary.light',
                    fontSize: 12,
                    fontWeight: 800,
                    lineHeight: '22px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  第 {target + 1} 组
                </Box>
              )
            }
          />
        </Box>
      )}

      <Box
        data-testid="three-option-grid"
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' },
          gap: 1,
          alignItems: 'stretch',
        }}
      >
        {SET_NAMES.map((_, index) => renderSet(index))}
      </Box>
      {analysis && analysis.length > 0 && (
        <Typography
          variant="caption"
          component="p"
          color="text.secondary"
          data-testid="option-legend"
          sx={{ mt: 1 }}
        >
          评分：模型估计的队伍强度，满分 100，淘汰赛队伍平均约 50。
          {preference && '玩家选择：其他玩家选这一组的估计比例，仅供参考。'}
        </Typography>
      )}
    </Box>
  );
};

export default AnalysisGrid;
