import { useState, type ComponentType, type PropsWithChildren, type Ref } from 'react';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { Accessibility } from '@dnd-kit/dom';
import {
  DragDropProvider,
  PointerSensor,
  useDraggable,
  useDroppable,
  type DragEndEvent,
} from '@dnd-kit/react';
import { useNavigate } from 'react-router-dom';
import GameCardArt from '../common/GameCardArt';
import CardSearch from '../common/CardSearch';
import { cardName } from '../../data';
import { MAX_RED, storeMineTeam } from '../../services/simulatorEntry';
import type { LayoutEvaluation } from '../../services/lineupProtocol';
import type {
  LayoutPosition,
  MoveSource,
  MoveTarget,
  TeamBuilderMode,
  TeamLayout,
} from '../../services/teamLayout';

const TEAM_NAMES = ['队伍一', '队伍二', '队伍三'];

interface DragData {
  source: MoveSource;
}

interface DropData {
  target: MoveTarget;
}

type OnMove = (source: MoveSource, target: MoveTarget) => void;

type Plugins = NonNullable<Parameters<typeof DragDropProvider>[0]['plugins']>;
type PluginList = Extract<Plugins, readonly unknown[]>;

export const Provider = DragDropProvider as unknown as ComponentType<
  PropsWithChildren<{ onDragEnd?: (event: DragEndEvent) => void; plugins?: Plugins }>
>;

export const withoutAccessibility = (defaults: PluginList): PluginList =>
  defaults.filter((plugin) => plugin !== Accessibility);

export const pointerSensors = [
  PointerSensor.configure({
    preventActivation: (event) =>
      event.target instanceof Element && Boolean(event.target.closest('[aria-label^="移除"]')),
  }),
];


export const TeamBuilderDndProvider = ({ onMove, children }: PropsWithChildren<{ onMove: OnMove }>) => (
  <Provider
    plugins={withoutAccessibility}
    onDragEnd={(event) => {
      const source = (event.operation.source?.data as DragData | undefined)?.source;
      const drop = event.operation.target?.data as DropData | undefined;
      if (event.canceled || !source || !drop) return;
      onMove(source, drop.target);
    }}
  >
    {children}
  </Provider>
);

export const RosterDragSource = ({
  kind,
  name,
  children,
}: PropsWithChildren<{ kind: MoveSource['kind']; name: string }>) => {
  const { ref, isDragging } = useDraggable<DragData>({
    id: `roster-${kind}-${name}`,
    type: kind,
    data: { source: { kind, name, from: null } },
    sensors: pointerSensors,
  });
  return (
    <Box ref={ref} sx={{ cursor: 'grab', touchAction: 'manipulation', opacity: isDragging ? 0.5 : 1 }}>
      {children}
    </Box>
  );
};

export const RosterDropZone = ({ children }: PropsWithChildren) => {
  const { ref, isDropTarget } = useDroppable<DropData>({
    id: 'roster-return',
    accept: ['hero', 'skill'],
    data: { target: null },
  });
  return (
    <Box ref={ref} sx={{ outline: isDropTarget ? '2px dashed' : 'none', outlineColor: 'primary.main' }}>
      {children}
    </Box>
  );
};

interface SlotTileProps {
  kind: MoveSource['kind'];
  name: string | null;
  label: string;
  disabled?: boolean;
  support: boolean;
  unseen: boolean;
  onOpen: () => void;
  tileRef?: Ref<HTMLButtonElement>;
  dragging?: boolean;
  dropTarget?: boolean;
}

const UnseenMark = ({ onPortrait }: { onPortrait: boolean }) => (
  <Typography
    component="span"
    aria-label="模型没见过的卡"
    sx={{
      position: 'absolute',
      ...(onPortrait
        ? { left: 0, right: 0, bottom: 0, textAlign: 'center' }
        : { top: -6, right: 4, px: 0.25, borderRadius: 0.5 }),
      fontSize: 9,
      lineHeight: '12px',
      fontWeight: 400,
      color: '#fffaf0',
      bgcolor: 'rgba(168,57,47,.9)',
      whiteSpace: 'nowrap',
    }}
  >
    未见过
  </Typography>
);

export const SlotTile = ({
  kind,
  name,
  label,
  disabled = false,
  support,
  unseen,
  onOpen,
  tileRef,
  dragging = false,
  dropTarget = false,
}: SlotTileProps) => {
  const isHero = kind === 'hero';
  return (
    <ButtonBase
      ref={tileRef}
      aria-label={label}
      disabled={disabled}
      onClick={onOpen}
      data-testid={!isHero && name ? `team-slot-skill-${name}` : undefined}
      sx={{
        display: isHero ? 'block' : 'flex',
        alignItems: 'center',
        width: '100%',
        position: 'relative',
        borderRadius: '6px',
        opacity: dragging ? 0.5 : 1,
        outline: dropTarget ? '3px solid' : 'none',
        outlineColor: 'primary.main',
        '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        ...(isHero
          ? {}
          : {
              minHeight: 32,
              px: { xs: 0.5, sm: 0.75 },
              justifyContent: 'flex-start',
              border: '1px solid',
              borderStyle: name ? 'solid' : 'dashed',
              borderColor: support ? '#456c5f' : name || disabled ? 'divider' : 'primary.main',
              bgcolor: name ? 'action.hover' : 'transparent',
              color: name ? 'text.primary' : disabled ? 'text.disabled' : 'primary.main',
              fontSize: { xs: 11, sm: 13 },
              fontWeight: name ? 700 : 400,
              lineHeight: 1.1,
              whiteSpace: { xs: 'normal', sm: 'nowrap' },
              pt: unseen ? { xs: '5px', sm: 0 } : 0,
              textWrap: 'balance',
              textAlign: 'left',
            }),
      }}
    >
      {isHero ? (
        name ? (
          <GameCardArt name={name} kind="hero" support={support} testIdPrefix="team-slot-card" />
        ) : (
          <Box
            sx={{
              aspectRatio: '160 / 248',
              display: 'grid',
              placeItems: 'center',
              border: '1.5px dashed',
              borderColor: 'primary.main',
              borderRadius: '6px',
              color: 'primary.main',
              fontSize: 12,
            }}
          >
            ＋武将
          </Box>
        )
      ) : (
        <>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {name ? cardName(name) : '＋战法'}
          </Box>
          {support && (
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, ml: 0.5, px: 0.375, fontSize: 10, color: '#fffaf0', bgcolor: 'rgba(69,108,95,.9)', borderRadius: 0.5, flex: 'none' }}>
              援
            </Box>
          )}
        </>
      )}
      {unseen && <UnseenMark onPortrait={isHero} />}
    </ButtonBase>
  );
};

interface SlotProps extends Omit<SlotTileProps, 'tileRef' | 'dragging' | 'dropTarget'> {
  position: LayoutPosition;
}

const Slot = ({ position, ...tile }: SlotProps) => {
  const { kind, name, disabled = false } = tile;
  const { ref: dropRef, isDropTarget } = useDroppable<DropData>({
    id: `slot-${position.team}-${position.slot}-${position.field}`,
    accept: kind,
    data: { target: position },
    disabled,
  });
  const { ref: dragRef, isDragging } = useDraggable<DragData>({
    id: `placed-${position.team}-${position.slot}-${position.field}`,
    type: kind,
    data: name ? { source: { kind, name, from: position } } : undefined,
    disabled: !name,
    sensors: pointerSensors,
  });
  return (
    <Box ref={dropRef} sx={{ minWidth: 0 }}>
      <SlotTile {...tile} tileRef={name ? dragRef : undefined} dragging={isDragging} dropTarget={isDropTarget} />
    </Box>
  );
};

interface CardPickerDialogProps {
  open: boolean;
  title?: string;
  kind: MoveSource['kind'];
  choices: string[];
  supportItems?: ReadonlySet<string>;
  emptyText: string;
  removeLabel?: string;
  searchable?: boolean;
  onPick: (name: string) => void;
  onRemove?: () => void;
  onClose: () => void;
  onExited?: () => void;
}

export const CardPickerDialog = ({
  open,
  title,
  kind,
  choices,
  supportItems,
  emptyText,
  removeLabel,
  searchable = false,
  onPick,
  onRemove,
  onClose,
  onExited,
}: CardPickerDialogProps) => (
  <Dialog open={open} onClose={onClose} slotProps={{ transition: { onExited } }} maxWidth="sm" fullWidth>
    <DialogTitle>{title}</DialogTitle>
    <DialogContent>
      {searchable && choices.length > 0 && (
        <Box sx={{ mb: 1.5 }}>
          <CardSearch
            items={choices}
            kind={kind === 'hero' ? 'hero' : 'tactic'}
            onPick={onPick}
            label={kind === 'hero' ? '搜索武将' : '搜索战法'}
            placeholder="名字、拼音或首字母"
          />
        </Box>
      )}
      {choices.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {emptyText}
        </Typography>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 1 }}>
          {choices.map((name) => (
            <ButtonBase key={name} aria-label={`选择${cardName(name)}`} onClick={() => onPick(name)} sx={{ display: 'block' }}>
              <GameCardArt
                name={name}
                kind={kind === 'hero' ? 'hero' : 'tactic'}
                support={Boolean(supportItems?.has(name))}
                testIdPrefix="team-picker-card"
              />
            </ButtonBase>
          ))}
        </Box>
      )}
    </DialogContent>
    <DialogActions>
      {onRemove && removeLabel && (
        <Button color="error" onClick={onRemove}>
          {removeLabel}
        </Button>
      )}
      <Button onClick={onClose}>取消</Button>
    </DialogActions>
  </Dialog>
);

interface PickerState {
  kind: MoveSource['kind'];
  position: LayoutPosition;
  current: string | null;
  title: string;
}

interface TeamBuilderProps {
  layout: TeamLayout;
  evaluation: LayoutEvaluation;
  mode: TeamBuilderMode;
  allocating: boolean;
  progress: number;
  error: string | null;
  onRetry: () => void;
  heroes: string[];
  skills: string[];
  placed: { heroes: Set<string>; skills: Set<string> };
  supportItems: ReadonlySet<string>;
  defaultSkill: Record<string, string>;
  onMove: OnMove;
  onRestoreAuto: () => void;
  onFillRemaining: () => void;
}

const TeamBuilder = ({
  layout,
  evaluation,
  mode,
  allocating,
  progress,
  error,
  onRetry,
  heroes,
  skills,
  placed,
  supportItems,
  defaultSkill,
  onMove,
  onRestoreAuto,
  onFillRemaining,
}: TeamBuilderProps) => {
  const navigate = useNavigate();
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const openPicker = (next: PickerState) => {
    setPicker(next);
    setPickerOpen(true);
  };

  const choices = picker
    ? picker.kind === 'hero'
      ? heroes.filter((hero) => !placed.heroes.has(hero))
      : skills.filter((skill) => {
          const carrier = layout[picker.position.team][picker.position.slot].hero;
          return !placed.skills.has(skill) && skill !== defaultSkill[carrier ?? ''];
        })
    : [];

  const pick = (name: string | null) => {
    if (!picker) return;
    if (name) onMove({ kind: picker.kind, name, from: null }, picker.position);
    else if (picker.current) onMove({ kind: picker.kind, name: picker.current, from: picker.position }, null);
    setPickerOpen(false);
  };

  const simulate = (team: TeamLayout[number]) => {
    storeMineTeam(
      team.map((slot) => ({
        name: slot.hero ?? '',
        skills: slot.skills,
        red: slot.hero && supportItems.has(slot.hero) ? MAX_RED : 0,
      }))
    );
    navigate('/simulate');
  };

  const unknownHeroes = new Set(evaluation.unknown.heroes);
  const unknownSkills = new Set(evaluation.unknown.skills);
  const slots = layout.flat();
  const canFill =
    (slots.some((slot) => !slot.hero) && heroes.some((hero) => !placed.heroes.has(hero))) ||
    (slots.some((slot) => slot.hero && slot.skills.includes(null)) &&
      skills.some((skill) => !placed.skills.has(skill)));

  return (
    <Box
      component="section"
      aria-label="队伍编排"
      sx={{ p: 1.25, mb: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper', textAlign: 'left' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, mb: 0.5, minHeight: 32 }}>
        <Typography component="h2" variant="h2">
          队伍编排
        </Typography>
        <Chip size="small" variant="outlined" label={mode === 'auto' ? '自动分配' : '已手动调整'} />
        {mode === 'manual' && (
          <>
            <Chip size="small" variant="outlined" color="primary" label="重置为自动分配" onClick={onRestoreAuto} />
            <Chip
              size="small"
              variant="outlined"
              color="primary"
              label="自动分配剩余格子"
              onClick={onFillRemaining}
              disabled={allocating || !canFill}
            />
          </>
        )}
        {allocating && (
          <>
            <CircularProgress size={16} aria-label="正在分配" />
            <Typography variant="caption" color="text.secondary" role="status">
              正在分配 {Math.round(progress * 100)}%
            </Typography>
          </>
        )}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        拖动卡片或点格子调整。评分是模型估计的队伍强度，满分 100，淘汰赛队伍平均约 50。
      </Typography>
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 1 }}
          action={
            <Button color="inherit" size="small" onClick={onRetry}>
              重试
            </Button>
          }
        >
          自动分配失败：{error}
        </Alert>
      )}
      {(unknownHeroes.size > 0 || unknownSkills.size > 0) && (
        <Typography variant="caption" color="text.secondary" role="note" sx={{ display: 'block', mb: 1 }}>
          标有「未见过」的卡不在模型的战报里，按一张普通的未知卡估算。
        </Typography>
      )}
      <Box sx={{ display: 'grid', gap: 1 }}>
        {layout.map((team, t) => {
          const strength = evaluation.strengths[t];
          return (
            <Box
              key={TEAM_NAMES[t]}
              data-testid={`team-builder-team-${t + 1}`}
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'repeat(3, minmax(0, 1fr))', sm: '64px repeat(3, minmax(0, 1fr))' },
                alignItems: 'center',
                gap: { xs: 0.5, sm: 1 },
                borderRadius: '8px',
                bgcolor: 'background.default',
                p: { xs: 0.75, sm: 1 },
                minWidth: 0,
              }}
            >
              <Box
                sx={{
                  gridColumn: { xs: '1 / -1', sm: 'auto' },
                  display: 'flex',
                  flexDirection: { xs: 'row', sm: 'column' },
                  alignItems: { xs: 'baseline', sm: 'flex-start' },
                  gap: { xs: 1, sm: 0.25 },
                }}
              >
                <Typography component="h3" variant="h3">
                  {TEAM_NAMES[t]}
                </Typography>
                {team.every((slot) => !slot.hero) ? (
                  <Typography variant="caption" color="text.secondary">空</Typography>
                ) : (
                  strength !== null && (
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 700, color: 'primary.dark', fontVariantNumeric: 'tabular-nums' }}
                    >
                      评分 {Math.round(strength * 100)}
                    </Typography>
                  )
                )}
                {team.every((slot) => slot.hero && slot.skills.every(Boolean)) && (
                  <Button
                    size="small"
                    variant="outlined"
                    aria-label={`模拟${TEAM_NAMES[t]}`}
                    onClick={() => simulate(team)}
                    sx={{
                      minHeight: 28,
                      minWidth: 0,
                      px: 1,
                      py: 0,
                      ml: { xs: 'auto', sm: 0 },
                      fontSize: 12,
                      color: 'primary.dark',
                      borderColor: 'primary.main',
                      bgcolor: 'action.hover',
                    }}
                  >
                    模拟
                  </Button>
                )}
              </Box>
              {team.map((slot, s) => (
                <Box key={s} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 0.75 }, minWidth: 0 }}>
                  <Box sx={{ width: { xs: 40, sm: 52 }, flex: 'none' }}>
                    <Slot
                      kind="hero"
                      name={slot.hero}
                      position={{ team: t, slot: s, field: 'hero' }}
                      label={`${TEAM_NAMES[t]}第${s + 1}位武将：${slot.hero ?? '空'}`}
                      support={Boolean(slot.hero && supportItems.has(slot.hero))}
                      unseen={Boolean(slot.hero && unknownHeroes.has(slot.hero))}
                      onOpen={() =>
                        openPicker({
                          kind: 'hero',
                          position: { team: t, slot: s, field: 'hero' },
                          current: slot.hero,
                          title: `${TEAM_NAMES[t]}：选择武将`,
                        })
                      }
                    />
                  </Box>
                  <Box sx={{ display: 'grid', gap: 0.75, flex: 1, minWidth: 0 }}>
                    {([0, 1] as const).map((field) => {
                      const skill = slot.skills[field];
                      return (
                        <Slot
                          key={field}
                          kind="skill"
                          name={skill}
                          position={{ team: t, slot: s, field }}
                          label={`${TEAM_NAMES[t]}${slot.hero ?? '空位'}战法${field + 1}：${cardName(skill ?? '空')}`}
                          disabled={!slot.hero}
                          support={Boolean(skill && supportItems.has(skill))}
                          unseen={Boolean(skill && unknownSkills.has(skill))}
                          onOpen={() =>
                            openPicker({
                              kind: 'skill',
                              position: { team: t, slot: s, field },
                              current: skill,
                              title: `${slot.hero}：选择战法`,
                            })
                          }
                        />
                      );
                    })}
                  </Box>
                </Box>
              ))}
            </Box>
          );
        })}
      </Box>

      <CardPickerDialog
        open={pickerOpen}
        title={picker?.title}
        kind={picker?.kind ?? 'hero'}
        choices={choices}
        supportItems={supportItems}
        emptyText={`当前阵容中没有未编入的${picker?.kind === 'hero' ? '武将' : '战法'}。`}
        removeLabel={picker?.current ? '移回当前阵容' : undefined}
        onPick={pick}
        onRemove={() => pick(null)}
        onClose={() => setPickerOpen(false)}
        onExited={() => setPicker(null)}
      />
    </Box>
  );
};

export default TeamBuilder;
