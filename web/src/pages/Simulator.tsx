import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Menu, MenuItem, Typography } from '@mui/material';
import PageIntro from '../components/common/PageIntro';
import SideEditor from '../components/simulator/SideEditor';
import SimulationResult from '../components/simulator/SimulationResult';
import { runSimulation } from '../services/simulatorClient';
import {
  SIDE_NAMES,
  emptyForm,
  exampleForm,
  formError,
  loadForm,
  saveForm,
  storedTeams,
  toSpec,
  type SideForm,
  type SimulatorForm,
  type StoredTeam,
} from '../services/simulatorForm';
import type { SimOutput } from '../sim';
import { DEFAULT_SEEDS } from '../sim/meta';

const TEAM_NAMES = ['队伍一', '队伍二', '队伍三'];

const Simulator = () => {
  const [form, setForm] = useState<SimulatorForm>(emptyForm);
  const [teams, setTeams] = useState<StoredTeam[]>([]);
  const [teamMenu, setTeamMenu] = useState<HTMLElement | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [output, setOutput] = useState<SimOutput | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const resultRef = useRef<HTMLHeadingElement>(null);

  // The stored draft is read after mount so the prerendered page and the first client render agree;
  // saving starts on the render after that, so the empty first form never replaces the draft.
  useEffect(() => {
    const stored = loadForm();
    if (stored) setForm(stored);
    setTeams(storedTeams());
    setRestored(true);
  }, []);
  useEffect(() => {
    if (restored) saveForm(form);
  }, [form, restored]);
  // Move focus to the result once it is on the page, so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (output) resultRef.current?.focus();
  }, [output]);

  const update = (next: SimulatorForm) => {
    setForm(next);
    setOutput(null);
    setFailure(null);
  };
  const setSide = (index: number, side: SideForm) => update(index === 0 ? [side, form[1]] : [form[0], side]);
  const problem = formError(form);

  const run = () => {
    if (problem || running) return;
    setRunning(true);
    setProgress(0);
    setFailure(null);
    runSimulation(toSpec(form), setProgress)
      .then(setOutput)
      .catch((error: Error) => setFailure(error.message))
      .finally(() => setRunning(false));
  };

  return (
    <Box sx={{ maxWidth: 1040, mx: 'auto' }}>
      <PageIntro
        eyebrow="估算 · 非游戏内结算"
        title="战斗模拟"
        description={`摆好双方的武将、战法和阵型，模拟 ${DEFAULT_SEEDS} 场，看胜负概率、伤害和剩余兵力。每侧至少一名武将，战法可以不填。`}
      />

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }}>
        <Button type="button" variant="outlined" size="small" onClick={() => update(exampleForm())}>
          填入示例阵容
        </Button>
        {teams.length > 0 && (
          <>
            <Button
              type="button"
              variant="outlined"
              size="small"
              id="simulator-team-button"
              aria-haspopup="menu"
              aria-controls={teamMenu ? 'simulator-team-menu' : undefined}
              aria-expanded={teamMenu ? true : undefined}
              onClick={(event) => setTeamMenu(event.currentTarget)}
            >
              带入队伍编排
            </Button>
            <Menu
              id="simulator-team-menu"
              anchorEl={teamMenu}
              open={teamMenu !== null}
              onClose={() => setTeamMenu(null)}
              MenuListProps={{ 'aria-labelledby': 'simulator-team-button' }}
            >
              {teams.map((team) => (
                <MenuItem
                  key={team.index}
                  onClick={() => {
                    setSide(0, { ...form[0], heroes: team.heroes });
                    setTeamMenu(null);
                  }}
                >
                  {TEAM_NAMES[team.index]}：{team.heroes.map((slot) => slot.hero).filter(Boolean).join('、')}
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
        <Button type="button" variant="text" size="small" onClick={() => update(emptyForm())}>
          清空
        </Button>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2, mb: 2 }}>
        {form.map((side, index) => (
          <SideEditor key={index} name={SIDE_NAMES[index]} side={side} onChange={(next) => setSide(index, next)} />
        ))}
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
        <Button type="button" variant="contained" size="large" onClick={run} disabled={problem !== null || running}>
          {running ? '模拟中…' : '开始模拟'}
        </Button>
        {problem && (
          <Typography variant="body2" color="text.secondary">
            {problem}
          </Typography>
        )}
      </Box>
      {running && <LinearProgress variant="determinate" value={progress * 100} aria-label="模拟进度" sx={{ mb: 2 }} />}
      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}

      <Box aria-live="polite">
        {output && (
          <>
            <Typography ref={resultRef} tabIndex={-1} component="h2" variant="h6" sx={{ mb: 1.5, outline: 'none' }}>
              模拟结果
            </Typography>
            <SimulationResult output={output} />
          </>
        )}
      </Box>
    </Box>
  );
};

export default Simulator;
