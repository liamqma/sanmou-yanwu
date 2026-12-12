import { useState, type ReactNode } from 'react';
import { Box, ButtonBase, MenuItem, Select, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/react';
import { uiColors } from '../../theme/theme';
import { GAME_CARD_FALLBACK, getGameAsset } from '../../gameAssets';
import { CardPickerDialog, Provider, SlotTile, pointerSensors, withoutAccessibility } from '../game/TeamBuilder';
import HeroPointsDialog from './HeroPointsDialog';
import type { SetupHero, SetupTeam } from '../../services/simulatorSetup';

export interface Formation {
  name: string;
  positions: number[];
}

export type Tone = 'mine' | 'theirs';

const ROWS = [
  { label: '前排', positions: [2, 5, 8] },
  { label: '后排', positions: [4, 6, 10] },
];
const COLUMNS = ['左', '中', '右'];

const TONES = {
  mine: { bg: uiColors.jade[100], border: uiColors.jade[300], ring: uiColors.jade[700] },
  theirs: { bg: uiColors.seal[100], border: uiColors.seal[300], ring: uiColors.seal[600] },
};

interface CellData {
  slot: number;
}

export const FormationDots = ({ formation, tone }: { formation: Formation; tone: Tone }) => (
  <Box
    aria-hidden="true"
    sx={{ display: 'inline-grid', gridTemplateColumns: 'repeat(3, 5px)', gap: '2px', ml: 0.75, verticalAlign: 'middle', flex: 'none' }}
  >
    {ROWS.flatMap((row) => row.positions).map((position) => (
      <Box
        key={position}
        sx={{
          width: 5,
          height: 5,
          borderRadius: '50%',
          bgcolor: formation.positions.includes(position) ? TONES[tone].ring : uiColors.neutral[300],
        }}
      />
    ))}
  </Box>
);

interface CellProps {
  slot: number;
  hero: string | null;
  label: string;
  tone: Tone;
  selected: boolean;
  onTap: () => void;
}

const Cell = ({ slot, hero, label, tone, selected, onTap }: CellProps) => {
  const colors = TONES[tone];
  const type = `${tone}-position`;
  const { ref: dropRef, isDropTarget } = useDroppable<CellData>({ id: `${type}-drop-${slot}`, accept: type, data: { slot } });
  const { ref: dragRef, isDragging } = useDraggable<CellData>({
    id: `${type}-${slot}`,
    type,
    data: { slot },
    sensors: pointerSensors,
  });
  const art = hero ? getGameAsset(hero, 'hero') : null;
  return (
    <Box ref={dropRef} sx={{ display: 'grid', placeItems: 'center' }}>
      <ButtonBase
        ref={dragRef}
        aria-label={label}
        aria-pressed={selected}
        onClick={onTap}
        sx={{
          width: { xs: 40, sm: 46 },
          height: { xs: 40, sm: 46 },
          borderRadius: '50%',
          overflow: 'hidden',
          touchAction: 'manipulation',
          border: hero ? '2px solid' : '1.5px dashed',
          borderColor: colors.border,
          bgcolor: hero ? colors.bg : 'transparent',
          opacity: isDragging ? 0.5 : 1,
          outline: selected || isDropTarget ? '3px solid' : 'none',
          outlineColor: colors.ring,
          outlineOffset: 2,
          boxShadow: hero ? '0 1px 3px rgba(44,41,30,.28)' : 'none',
          '&:focus-visible': { outline: '3px solid', outlineColor: colors.ring, outlineOffset: 2 },
        }}
      >
        {hero && (
          <img
            src={art?.path ?? GAME_CARD_FALLBACK}
            alt=""
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 14%' }}
          />
        )}
      </ButtonBase>
    </Box>
  );
};

const FreeCell = () => (
  <Box sx={{ display: 'grid', placeItems: 'center', height: { xs: 40, sm: 46 } }}>
    <Box sx={{ width: 22, height: 4, borderRadius: '2px', bgcolor: uiColors.neutral[200] }} />
  </Box>
);

const swapped = <T,>(items: T[], first: number, second: number): T[] =>
  items.map((item, index) => (index === first ? items[second] : index === second ? items[first] : item));

export const Battlefield = ({
  team,
  formation,
  tone,
  title,
  onSwap,
}: {
  team: SetupTeam;
  formation?: Formation;
  tone: Tone;
  title: string;
  onSwap: (heroes: SetupHero[]) => void;
}) => {
  const [active, setActive] = useState<number | null>(null);
  const swap = (first: number, second: number) => {
    setActive(null);
    if (first !== second) onSwap(swapped(team.heroes, first, second));
  };
  const tap = (slot: number) => {
    if (active === slot) setActive(null);
    else if (active === null) setActive(slot);
    else swap(active, slot);
  };
  return (
    <Box sx={{ mb: 1.25 }}>
      <Provider
        plugins={withoutAccessibility}
        onDragEnd={(event) => {
          const source = event.operation.source?.data as CellData | undefined;
          const target = event.operation.target?.data as CellData | undefined;
          if (event.canceled || !source || !target) return;
          swap(source.slot, target.slot);
        }}
      >
        <Box
          role="group"
          aria-label={`${title}站位`}
          sx={{ display: 'grid', gap: 0.75, py: 1, px: 1, borderRadius: '10px', bgcolor: uiColors.neutral[50], border: '1px solid', borderColor: 'divider' }}
        >
          {ROWS.map((row) => (
            <Box key={row.label} sx={{ display: 'grid', gridTemplateColumns: '28px minmax(0, 1fr)', alignItems: 'center' }}>
              <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 11 }}>
                {row.label}
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                {row.positions.map((position, column) => {
                  const slot = formation ? formation.positions.indexOf(position) : -1;
                  if (slot < 0) return <FreeCell key={position} />;
                  const hero = team.heroes[slot]?.name ?? null;
                  return (
                    <Cell
                      key={position}
                      slot={slot}
                      hero={hero}
                      tone={tone}
                      label={`${title}${row.label}${COLUMNS[column]}：${hero ?? '空'}`}
                      selected={active === slot}
                      onTap={() => tap(slot)}
                    />
                  );
                })}
              </Box>
            </Box>
          ))}
        </Box>
      </Provider>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, textAlign: 'center' }}>
        点两个头像交换站位
      </Typography>
    </Box>
  );
};

interface PickerState {
  kind: 'hero' | 'skill';
  slot: number;
  field: 'hero' | 0 | 1;
  current: string | null;
  title: string;
}

interface SimTeamCardProps {
  title: string;
  team: SetupTeam;
  tone: Tone;
  formations: Formation[];
  heroes: string[];
  skills: string[];
  innate: Record<string, string>;
  onChange: (team: SetupTeam) => void;
  onHero: (slot: number, update: (hero: SetupHero) => SetupHero) => void;
  top?: ReactNode;
  footer?: ReactNode;
}

export const SimCard = ({ label, top, children }: { label: string; top?: ReactNode; children: ReactNode }) => (
  <Box
    component="section"
    aria-label={label}
    sx={{ p: 1.5, mb: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper' }}
  >
    {top}
    {children}
  </Box>
);

const SimTeamCard = ({ title, team, tone, formations, heroes, skills, innate, onChange, onHero, top, footer }: SimTeamCardProps) => {
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pointsSlot, setPointsSlot] = useState<number | null>(null);
  const [pointsOpen, setPointsOpen] = useState(false);
  const formation = formations.find((item) => item.name === team.formation);
  const usedHeroes = new Set(team.heroes.map((hero) => hero.name).filter(Boolean));
  const usedSkills = new Set(team.heroes.flatMap((hero) => hero.skills).filter(Boolean));

  const choices = picker
    ? picker.kind === 'hero'
      ? heroes.filter((hero) => !usedHeroes.has(hero))
      : skills.filter((skill) => !usedSkills.has(skill) && skill !== innate[team.heroes[picker.slot].name ?? ''])
    : [];

  const open = (next: PickerState) => {
    setPicker(next);
    setPickerOpen(true);
  };

  const place = (name: string | null) => {
    if (!picker) return;
    const next = team.heroes.map((hero) => ({ ...hero, skills: [...hero.skills] as typeof hero.skills }));
    const target = next[picker.slot];
    if (picker.field === 'hero') {
      target.name = name;
      target.spread = null;
      if (!name) target.skills = [null, null];
      else target.skills = target.skills.map((skill) => (skill === innate[name] ? null : skill)) as typeof target.skills;
    } else {
      target.skills[picker.field] = name;
    }
    onChange({ ...team, heroes: next });
    setPickerOpen(false);
  };

  return (
    <SimCard label={title} top={top}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 1.25 }}>
        <Typography component="h2" variant="h2">
          {title}
        </Typography>
        <Select
          size="small"
          value={team.formation}
          onChange={(event) => onChange({ ...team, formation: String(event.target.value) })}
          inputProps={{ 'aria-label': `${title}阵型` }}
          sx={{ fontSize: 13, '& .MuiSelect-select': { py: 0.75 } }}
        >
          {formations.map((item) => (
            <MenuItem key={item.name} value={item.name}>
              {item.name}
              <FormationDots formation={item} tone={tone} />
            </MenuItem>
          ))}
        </Select>
      </Box>
      <Battlefield key={team.formation} team={team} formation={formation} tone={tone} title={title} onSwap={(heroes) => onChange({ ...team, heroes })} />
      <Box
        data-testid={`simulator-team-${tone}`}
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: { xs: 0.5, sm: 1 }, minWidth: 0 }}
      >
        {team.heroes.map((hero, slot) => (
          <Box key={slot} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 0.75 }, minWidth: 0 }}>
            <Box sx={{ width: { xs: 40, sm: 52 }, flex: 'none' }}>
              <SlotTile
                kind="hero"
                name={hero.name}
                label={`${title}第${slot + 1}位武将：${hero.name ?? '空'}`}
                support={false}
                unseen={false}
                onOpen={() => {
                  if (hero.name) {
                    setPointsSlot(slot);
                    setPointsOpen(true);
                  } else open({ kind: 'hero', slot, field: 'hero', current: null, title: `${title}：选择武将` });
                }}
              />
            </Box>
            <Box sx={{ display: 'grid', gap: 0.75, flex: 1, minWidth: 0 }}>
              {([0, 1] as const).map((field) => (
                <SlotTile
                  key={field}
                  kind="skill"
                  name={hero.skills[field]}
                  label={`${title}${hero.name ?? '空位'}战法${field + 1}：${hero.skills[field] ?? '空'}`}
                  disabled={!hero.name}
                  support={false}
                  unseen={false}
                  onOpen={() =>
                    open({ kind: 'skill', slot, field, current: hero.skills[field], title: `${hero.name}：选择战法` })
                  }
                />
              ))}
            </Box>
          </Box>
        ))}
      </Box>
      {footer}
      <HeroPointsDialog
        open={pointsOpen}
        hero={pointsSlot === null ? null : team.heroes[pointsSlot]}
        onUpdate={(update) => {
          if (pointsSlot !== null) onHero(pointsSlot, update);
        }}
        onReplace={() => {
          if (pointsSlot === null) return;
          setPointsOpen(false);
          open({ kind: 'hero', slot: pointsSlot, field: 'hero', current: team.heroes[pointsSlot].name, title: `${title}：选择武将` });
        }}
        onClose={() => setPointsOpen(false)}
      />
      <CardPickerDialog
        open={pickerOpen}
        title={picker?.title}
        kind={picker?.kind ?? 'hero'}
        choices={choices}
        emptyText={`没有可选的${picker?.kind === 'hero' ? '武将' : '战法'}。`}
        removeLabel={picker?.current ? '移除' : undefined}
        searchable
        onPick={place}
        onRemove={() => place(null)}
        onClose={() => setPickerOpen(false)}
        onExited={() => setPicker(null)}
      />
    </SimCard>
  );
};

export default SimTeamCard;
