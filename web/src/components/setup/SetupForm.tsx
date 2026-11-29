import { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import CardList from '../common/CardList';
import CardSearch from '../common/CardSearch';
import { useGame } from '../../context/GameContext';
import { validateGameInput } from '../../services/gameLogic';
import { beginTelemetrySession } from '../../services/telemetry';
import GameLoadingPanel from '../common/GameLoadingPanel';

interface SetupFormProps {
  onStartGame?: () => void;
}

const SetupForm = ({ onStartGame }: SetupFormProps = {}) => {
  const [heroes, setHeroes] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { state, dispatch } = useGame();
  const skillSearchRef = useRef<HTMLInputElement>(null);

  const {
    availableHeroes,
    availableSkills,
    heroSkills,
    databaseLoaded,
    maxSeason,
    selectedSeason,
  } = state;

  // Hero skills already selected count
  const heroSkillSet = new Set(heroSkills);
  const selectedHeroSkillCount = skills.filter(s => heroSkillSet.has(s)).length;

  // Filter available skills: exclude already-selected, and limit hero skills to 1
  const filteredSkills = availableSkills.filter(s => {
    if (skills.includes(s)) return false; // already selected
    // If it's a hero skill and we already have 1, block more
    if (heroSkillSet.has(s) && selectedHeroSkillCount >= 1) return false;
    return true;
  });

  const handleAddHero = (hero: string) => {
    if (heroes.length < 4) {
      setHeroes([...heroes, hero]);
      // The fourth hero hands the keyboard to the skills.
      if (heroes.length === 3) setTimeout(() => skillSearchRef.current?.focus());
    }
  };

  const handleRemoveHero = (hero: string) => {
    setHeroes(heroes.filter(h => h !== hero));
  };

  const handleAddSkill = (skill: string) => {
    if (skills.length < 8) {
      setSkills([...skills, skill]);
    }
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills(skills.filter(s => s !== skill));
  };

  const handleStartGame = () => {
    const validation = validateGameInput(heroes, skills);
    if (!validation.valid) {
      setError(validation.error ?? null);
      return;
    }

    beginTelemetrySession();
    dispatch({ type: 'START_GAME', heroes, skills });
    onStartGame?.();
  };

  const canStartGame = heroes.length === 4 && skills.length === 8;

  if (!databaseLoaded) {
    return (
      <GameLoadingPanel
        label="正在加载演武资料"
        detail="正在核对武将与战法名册…"
        variant="page"
      />
    );
  }

  const section = (title: string, count: number, total: number, unit: string) => (
    <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', mb: 0.75 }}>
      <Typography component="h2" variant="h2">
        {title} ({count}/{total})
      </Typography>
      <Typography variant="caption" color={count === total ? 'success.dark' : 'text.secondary'}>
        {count === total ? '已齐' : `还差 ${total - count} ${unit}`}
      </Typography>
    </Box>
  );

  return (
    <Box sx={{ maxWidth: 720, mx: 'auto' }}>
      <Typography component="h1" variant="h1">
        演武配将与战法推荐
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
        录入开局的 4 名武将和 8 个战法，每轮告诉你选哪一组、三队怎么排。
      </Typography>

      <FormControl size="small" sx={{ width: { xs: '100%', sm: 160 }, mb: 2 }}>
        <InputLabel id="season-select-label">当前赛季</InputLabel>
        <Select
          labelId="season-select-label"
          id="season-select"
          data-testid="season-select"
          value={selectedSeason ?? ''}
          label="当前赛季"
          onChange={(event) => dispatch({ type: 'SET_SEASON', season: Number(event.target.value) })}
        >
          {Array.from({ length: maxSeason }, (_, index) => index + 1).map((season) => (
            <MenuItem key={season} value={season}>
              赛季 {season}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Box sx={{ mb: 2.5 }}>
        {section('初始武将', heroes.length, 4, '名')}
        <CardSearch
          items={availableHeroes.filter((hero) => !heroes.includes(hero))}
          kind="hero"
          onPick={handleAddHero}
          label="输入武将名或拼音..."
          placeholder="名字、拼音或首字母，如 gy"
          disabled={heroes.length >= 4}
        />
        {heroes.length > 0 && (
          <Box sx={{ mt: 1 }}>
            <CardList kind="hero" items={heroes} onRemove={handleRemoveHero} />
          </Box>
        )}
      </Box>

      <Box sx={{ mb: 2.5 }}>
        {section('初始战法', skills.length, 8, '个')}
        <CardSearch
          items={filteredSkills}
          kind="tactic"
          onPick={handleAddSkill}
          label="输入战法名或拼音..."
          placeholder="名字、拼音或首字母"
          disabled={skills.length >= 8}
          inputRef={skillSearchRef}
        />
        {skills.length > 0 && (
          <Box sx={{ mt: 1 }}>
            <CardList kind="tactic" items={skills} onRemove={handleRemoveSkill} />
          </Box>
        )}
      </Box>

      <Button variant="contained" size="large" fullWidth onClick={handleStartGame} disabled={!canStartGame}>
        开始对局
      </Button>
    </Box>
  );
};

export default SetupForm;
