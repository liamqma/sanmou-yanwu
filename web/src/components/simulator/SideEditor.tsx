import { useId, useState } from 'react';
import { Autocomplete, Box, Button, Collapse, MenuItem, Paper, TextField, Typography } from '@mui/material';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { defaultSkill } from '../../data';
import type { StatKey, TroopName } from '../../sim';
import { FORMATIONS, allocPoints } from '../../sim/meta';
import { HERO_OPTIONS, SKILL_OPTIONS, emptyHero, type HeroForm, type SideForm } from '../../services/simulatorForm';
import { filterByPinyin } from '../../utils/pinyin';

const SLOT_NAMES = ['一号位', '二号位', '三号位'];
const TROOPS: TroopName[] = ['盾', '弓', '枪', '骑'];
const STATS: [StatKey, string][] = [['wl', '武力'], ['zl', '智力'], ['ts', '统率'], ['xg', '先攻']];
const RED_LEVELS = [0, 1, 2, 3, 4, 5];
const SKILL_LABELS = ['战法一', '战法二'] as const;
const RED_LABELS = ['自带战法红度', '战法一红度', '战法二红度'] as const;
const filterNames = (options: string[], { inputValue }: { inputValue: string }) => filterByPinyin(options, inputValue).slice(0, 40);
// A select whose empty value is a real choice ("the hero's own"): show that choice instead of a floating label.
const WITH_DEFAULT = { select: { displayEmpty: true }, inputLabel: { shrink: true } };

interface SideEditorProps {
  name: string;
  side: SideForm;
  onChange: (side: SideForm) => void;
}

/** One side of the battle. Every slot is a group named "<side><slot>", so its short field labels stay unique. */
const SideEditor = ({ name, side, onChange }: SideEditorProps) => {
  const [more, setMore] = useState(false);
  const headingId = useId();
  const formation = FORMATIONS.find((item) => item.name === side.formation) ?? FORMATIONS[0];
  const setHero = (index: number, patch: Partial<HeroForm>) =>
    onChange({ ...side, heroes: side.heroes.map((slot, k) => (k === index ? { ...slot, ...patch } : slot)) as SideForm['heroes'] });
  const pickedHeroes = side.heroes.map((slot) => slot.hero);
  const pickedSkills = side.heroes.flatMap((slot) => slot.skills);

  return (
    <Paper component="section" aria-labelledby={headingId} variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
        <Typography id={headingId} component="h2" variant="h6" sx={{ flex: 'none' }}>
          {name}
        </Typography>
        <TextField
          select
          size="small"
          label="阵型"
          value={formation.name}
          onChange={(event) => onChange({ ...side, formation: event.target.value })}
          sx={{ ml: 'auto', minWidth: 132 }}
        >
          {FORMATIONS.map((item) => (
            <MenuItem key={item.id} value={item.name}>
              {item.name}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      {side.heroes.map((slot, index) => {
        const signature = slot.hero ? defaultSkill[slot.hero] : null;
        const heroOptions = HERO_OPTIONS.filter((option) => option === slot.hero || !pickedHeroes.includes(option));
        const skillOptions = (own: string | null) =>
          SKILL_OPTIONS.filter((option) => option === own || (!pickedSkills.includes(option) && option !== signature));
        return (
          <Box
            key={index}
            role="group"
            aria-label={`${name}${SLOT_NAMES[index]}`}
            sx={{ pt: index ? 1.5 : 0, mt: index ? 1.5 : 0, borderTop: index ? 1 : 0, borderColor: 'divider' }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              {SLOT_NAMES[index]} · {formation.front[index] ? '前排' : '后排'}
              {signature ? ` · 自带 ${signature}` : ''}
            </Typography>
            <Autocomplete
              size="small"
              options={heroOptions}
              value={slot.hero}
              onChange={(_, value) => setHero(index, value ? { hero: value } : emptyHero())}
              filterOptions={filterNames}
              noOptionsText="没有匹配的武将"
              renderInput={(params) => <TextField {...params} label="武将" placeholder="名字或拼音" />}
            />
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mt: 1.25 }}>
              {([0, 1] as const).map((k) => (
                <Autocomplete
                  key={k}
                  size="small"
                  disabled={!slot.hero}
                  options={skillOptions(slot.skills[k])}
                  value={slot.skills[k]}
                  onChange={(_, value) => setHero(index, { skills: (k === 0 ? [value, slot.skills[1]] : [slot.skills[0], value]) as HeroForm['skills'] })}
                  filterOptions={filterNames}
                  noOptionsText="没有匹配的战法"
                  renderInput={(params) => <TextField {...params} label={SKILL_LABELS[k]} />}
                />
              ))}
            </Box>
            <Collapse in={more && slot.hero !== null} unmountOnExit>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' }, gap: 1, rowGap: 1.25, mt: 1.25 }}>
                <TextField select size="small" label="兵种" value={slot.troop ?? ''} slotProps={WITH_DEFAULT} onChange={(event) => setHero(index, { troop: (event.target.value || null) as TroopName | null })}>
                  <MenuItem value="">武将自带</MenuItem>
                  {TROOPS.map((troop) => (
                    <MenuItem key={troop} value={troop}>
                      {troop}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField select size="small" label={`加点（${allocPoints(slot.red)} 点）`} value={slot.alloc ?? ''} slotProps={WITH_DEFAULT} onChange={(event) => setHero(index, { alloc: (event.target.value || null) as StatKey | null })}>
                  <MenuItem value="">最高属性</MenuItem>
                  {STATS.map(([key, label]) => (
                    <MenuItem key={key} value={key}>
                      {label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField select size="small" label="武将红度" value={slot.red} onChange={(event) => setHero(index, { red: Number(event.target.value) })}>
                  {RED_LEVELS.map((level) => (
                    <MenuItem key={level} value={level}>
                      {level}
                    </MenuItem>
                  ))}
                </TextField>
                {RED_LABELS.map((label, k) => (
                  <TextField
                    key={label}
                    select
                    size="small"
                    label={label}
                    value={slot.skillRed[k]}
                    disabled={k > 0 && slot.skills[k - 1] === null}
                    onChange={(event) => setHero(index, { skillRed: slot.skillRed.map((value, j) => (j === k ? Number(event.target.value) : value)) as HeroForm['skillRed'] })}
                  >
                    {RED_LEVELS.map((level) => (
                      <MenuItem key={level} value={level}>
                        {level}
                      </MenuItem>
                    ))}
                  </TextField>
                ))}
              </Box>
            </Collapse>
          </Box>
        );
      })}

      <Button
        type="button"
        size="small"
        aria-expanded={more}
        onClick={() => setMore((open) => !open)}
        startIcon={more ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        sx={{ mt: 1.5 }}
      >
        {more ? `收起${name}的兵种、加点、红度` : `设置${name}的兵种、加点、红度`}
      </Button>
    </Paper>
  );
};

export default SideEditor;
