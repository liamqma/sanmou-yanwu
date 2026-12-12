import { useState, type ReactNode } from 'react';
import { Box, MenuItem, Select, Typography } from '@mui/material';
import { brandFont, uiColors } from '../../theme/theme';
import { CardPickerDialog, SlotTile } from '../game/TeamBuilder';
import HeroPointsDialog from './HeroPointsDialog';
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
  mine: { bg: uiColors.jade[100], border: uiColors.jade[300], ink: uiColors.jade[800] },
  theirs: { bg: uiColors.seal[100], border: uiColors.seal[300], ink: uiColors.seal[800] },
};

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
            </MenuItem>
          ))}
        </Select>
        <PositionGrid team={team} formation={formation} tone={tone} label={`${title}站位`} />
      </Box>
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
