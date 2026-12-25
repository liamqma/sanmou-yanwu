import { useState, type ReactNode } from 'react';
import { Box, MenuItem, Select, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/react';
import { brandFont, uiColors } from '../../theme/theme';
import { CardPickerDialog, Provider, SlotTile, pointerSensors, withoutAccessibility } from '../game/TeamBuilder';
import HeroPointsDialog from './HeroPointsDialog';
import { cardName } from '../../data';
import type { SetupHero, SetupTeam } from '../../services/simulatorSetup';

export interface Formation {
  name: string;
  positions: number[];
}

export type Tone = 'mine' | 'theirs';

const GRID_ROWS = [
  [2, 5, 8],
  [4, 6, 10],
];

const TONES = {
  mine: { bg: uiColors.jade[100], border: uiColors.jade[300], ink: uiColors.jade[800], ring: uiColors.jade[700] },
  theirs: { bg: uiColors.seal[100], border: uiColors.seal[300], ink: uiColors.seal[800], ring: uiColors.seal[600] },
};

interface SlotData {
  slot: number;
}

export const FormationDots = ({ formation, tone }: { formation: Formation; tone: Tone }) => (
  <Box
    aria-hidden="true"
    sx={{ display: 'inline-grid', gridTemplateColumns: 'repeat(3, 5px)', gap: '2px', ml: 0.75, verticalAlign: 'middle', flex: 'none' }}
  >
    {GRID_ROWS.flat().map((position) => (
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

export const PositionGrid = ({ team, formation, tone, label }: { team: SetupTeam; formation?: Formation; tone: Tone; label: string }) => {
  const at = new Map(formation?.positions.map((position, slot) => [position, team.heroes[slot]?.name ?? null]));
  const colors = TONES[tone];
  return (
    <Box
      role="img"
      aria-label={label}
      sx={{ ml: 'auto', display: 'grid', gridTemplateColumns: 'repeat(3, 20px)', gridTemplateRows: 'repeat(2, 20px)', gap: '3px', flex: 'none' }}
    >
      {GRID_ROWS.flat().map((position) => {
        const occupied = at.has(position);
        const name = at.get(position);
        return (
          <Box
            key={position}
            data-position={position}
            data-occupied={occupied ? 'true' : 'false'}
            sx={{
              borderRadius: '5px',
              border: '1px solid',
              borderColor: occupied ? colors.border : 'divider',
              bgcolor: occupied ? colors.bg : uiColors.neutral[50],
              color: colors.ink,
              fontFamily: brandFont,
              fontSize: 12,
              fontWeight: 700,
              lineHeight: '18px',
              textAlign: 'center',
            }}
          >
            {name ? [...name][0] : ''}
          </Box>
        );
      })}
    </Box>
  );
};

const swapped = <T,>(items: T[], first: number, second: number): T[] =>
  items.map((item, index) => (index === first ? items[second] : index === second ? items[first] : item));

const HeroSlot = ({ tone, slot, ...tile }: { tone: Tone; slot: number; name: string | null; label: string; onOpen: () => void }) => {
  const type = `${tone}-hero`;
  const { ref: dropRef, isDropTarget } = useDroppable<SlotData>({ id: `${type}-drop-${slot}`, accept: type, data: { slot } });
  const { ref: dragRef, isDragging } = useDraggable<SlotData>({
    id: `${type}-${slot}`,
    type,
    data: { slot },
    disabled: !tile.name,
    sensors: pointerSensors,
  });
  return (
    <Box ref={dropRef} sx={{ minWidth: 0, touchAction: tile.name ? 'manipulation' : 'auto' }}>
      <SlotTile
        kind="hero"
        support={false}
        unseen={false}
        {...tile}
        tileRef={tile.name ? dragRef : undefined}
        dragging={isDragging}
        dropTarget={isDropTarget}
      />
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
    const next = team.heroes.map((hero): SetupHero => ({ ...hero, skills: [...hero.skills], carriedRed: [...hero.carriedRed] }));
    const target = next[picker.slot];
    if (picker.field === 'hero') {
      if (name !== target.name) {
        target.red = 0;
        target.grade = 0;
        target.spread = null;
      }
      target.name = name;
      for (const field of [0, 1] as const) {
        if (!name || target.skills[field] === innate[name]) {
          target.skills[field] = null;
          target.carriedRed[field] = 0;
        }
      }
    } else {
      if (target.skills[picker.field] !== name) target.carriedRed[picker.field] = 0;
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
        <PositionGrid team={team} formation={formation} tone={tone} label={`${title}站位`} />
      </Box>
      <Provider
        plugins={withoutAccessibility}
        onDragEnd={(event) => {
          const source = event.operation.source?.data as SlotData | undefined;
          const target = event.operation.target?.data as SlotData | undefined;
          if (event.canceled || !source || !target || source.slot === target.slot) return;
          onChange({ ...team, heroes: swapped(team.heroes, source.slot, target.slot) });
        }}
      >
        <Box
          data-testid={`simulator-team-${tone}`}
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: { xs: 0.5, sm: 1 }, minWidth: 0 }}
        >
          {team.heroes.map((hero, slot) => (
            <Box key={slot} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 0.75 }, minWidth: 0 }}>
              <Box sx={{ width: { xs: 40, sm: 52 }, flex: 'none' }}>
                <HeroSlot
                  tone={tone}
                  slot={slot}
                  name={hero.name}
                  label={`${title}第${slot + 1}位武将：${hero.name ?? '空'}`}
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
                    label={`${title}${hero.name ?? '空位'}战法${field + 1}：${cardName(hero.skills[field] ?? '空')}`}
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
      </Provider>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
        点头像调红度、品级和加点，拖动头像可交换站位
      </Typography>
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
