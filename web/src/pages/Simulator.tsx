import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import commonTeams from 'virtual:common-teams';
import { formationList } from '../../../sim/engine/formations.mjs';
import PageIntro from '../components/common/PageIntro';
import GameLoadingPanel from '../components/common/GameLoadingPanel';
import SimTeamCard from '../components/simulator/SimTeamCard';
import {
  AllResultView,
  BattleLogDialog,
  CommonTeamDialog,
  PairResultView,
  SettingsDialog,
  type TeamRow,
} from '../components/simulator/SimResults';
import { database, defaultSkill } from '../data';
import { runSimulator } from '../services/simulatorClient';
import {
  emptySetup,
  parseSetup,
  teamComplete,
  teamFromBuild,
  toSimTeam,
  type OpponentMode,
  type SetupHero,
  type SetupTeam,
  type SimulatorSetup,
} from '../services/simulatorSetup';
import type { PairResult, SampleLog, SimTeam } from '../services/simulatorProtocol';
import { storage } from '../utils/storage';

const FORMATIONS = formationList().map(({ name, positions }) => ({ name, positions }));
const FORMATION_NAMES = FORMATIONS.map(({ name }) => name);
const HEROES = Object.keys(database.heroes);
const SKILLS = Object.keys(database.skills);
const COMMON_NAMES = commonTeams.teams.map((team) => team.builds[0].heroes.map((hero) => hero.name));
const COMMON_BUILDS: SimTeam[][] = commonTeams.teams.map((team) =>
  team.builds.map((build) => toSimTeam(teamFromBuild(build.formation, build.heroes)))
);

type View =
  | { kind: 'setup' }
  | { kind: 'pair'; result: PairResult | null; mine: SimTeam; theirs: SimTeam }
  | { kind: 'all'; rates: (number | null)[]; average: number | null; done: number; mine: SimTeam };

const isDefault = (hero: SetupHero) => hero.red === 0 && hero.alloc === 'auto';

const Simulator = () => {
  const [setup, setSetup] = useState<SimulatorSetup>(emptySetup);
  const [restored, setRestored] = useState(false);
  const [view, setView] = useState<View>({ kind: 'setup' });
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [sample, setSample] = useState<{ open: boolean; seed: number; log: SampleLog | null }>({
    open: false,
    seed: 1,
    log: null,
  });
  const runRef = useRef(0);

  useEffect(() => {
    setSetup(parseSetup(storage.loadSimulator(), database, FORMATION_NAMES));
    setRestored(true);
  }, []);

  useEffect(() => {
    if (restored) storage.saveSimulator(setup);
  }, [setup, restored]);

  useEffect(
    () => () => {
      runRef.current++;
    },
    []
  );

  const shown = setup.mode === 'all' ? [setup.mine] : [setup.mine, setup.theirs];
  const ready = teamComplete(setup.mine) && (setup.mode === 'all' || teamComplete(setup.theirs));
  const allDefault = shown.every((team) => team.heroes.every(isDefault));
  const settingsTeams = useMemo(
    () => [
      { label: '我方', team: setup.mine },
      ...(setup.mode === 'all' ? [] : [{ label: '对手', team: setup.theirs }]),
    ],
    [setup]
  );

  const update = (change: Partial<SimulatorSetup>) => setSetup((current) => ({ ...current, ...change }));

  const fail = (run: number) => (failure: Error) => {
    if (run !== runRef.current) return;
    setError(failure.message);
    setView({ kind: 'setup' });
  };

  const runPair = (mine: SimTeam, theirs: SimTeam) => {
    const run = ++runRef.current;
    setError(null);
    setSample({ open: false, seed: 1, log: null });
    setView({ kind: 'pair', result: null, mine, theirs });
    runSimulator('pair', { mine, theirs }).then((result) => {
      if (run === runRef.current) setView({ kind: 'pair', result, mine, theirs });
    }, fail(run));
  };

  const runAll = (mine: SimTeam) => {
    const run = ++runRef.current;
    setError(null);
    const empty = COMMON_BUILDS.map(() => null);
    setView({ kind: 'all', rates: empty, average: null, done: 0, mine });
    runSimulator('all', { mine, teams: COMMON_BUILDS }, (done, _total, team) => {
      if (run !== runRef.current || !team) return;
      setView((current) => {
        if (current.kind !== 'all') return current;
        const rates = [...current.rates];
        rates[team.index] = team.winRate;
        return { ...current, rates, done };
      });
    }).then((result) => {
      if (run !== runRef.current) return;
      setView({
        kind: 'all',
        rates: result.teams.map((team) => team.winRate),
        average: result.average,
        done: result.teams.length,
        mine,
      });
    }, fail(run));
  };

  const start = () => {
    if (!ready) return;
    const mine = toSimTeam(setup.mine);
    if (setup.mode === 'all') runAll(mine);
    else runPair(mine, toSimTeam(setup.theirs));
  };

  const commonTeam = (index: number): SetupTeam => {
    const build = commonTeams.teams[index].builds[0];
    return teamFromBuild(build.formation, build.heroes);
  };

  const pickCommon = (index: number) => {
    update({ theirs: commonTeam(index) });
    setPicking(false);
  };

  const pickRow = (index: number) => {
    const theirs = commonTeam(index);
    update({ mode: 'one', theirs });
    runPair(toSimTeam(setup.mine), toSimTeam(theirs));
  };

  const showSample = (seed: number) => {
    if (view.kind !== 'pair') return;
    setSample({ open: true, seed, log: null });
    const { mine, theirs } = view;
    runSimulator('sample', { mine, theirs, seed }).then(
      (log) => setSample((current) => (current.seed === seed ? { ...current, log } : current)),
      (failure: Error) => {
        setSample((current) => ({ ...current, open: false }));
        setError(failure.message);
      }
    );
  };

  const changeHero = (group: number, slot: number, hero: SetupHero) => {
    const key = group === 0 ? 'mine' : 'theirs';
    setSetup((current) => ({
      ...current,
      [key]: { ...current[key], heroes: current[key].heroes.map((item, index) => (index === slot ? hero : item)) },
    }));
  };

  const back = () => {
    runRef.current++;
    setView({ kind: 'setup' });
  };

  const teamCard = (key: 'mine' | 'theirs', title: string, extra?: Partial<Parameters<typeof SimTeamCard>[0]>) => (
    <SimTeamCard
      title={title}
      team={setup[key]}
      tone={key}
      formations={FORMATIONS}
      heroes={HEROES}
      skills={SKILLS}
      innate={defaultSkill}
      onChange={(team) => update({ [key]: team })}
      {...extra}
    />
  );

  const modeSwitch = (
    <ToggleButtonGroup
      value={setup.mode}
      exclusive
      fullWidth
      size="small"
      aria-label="对手"
      onChange={(_, mode: OpponentMode | null) => {
        if (mode) update({ mode });
      }}
      sx={{ mb: 1.25, '& .MuiToggleButton-root': { minHeight: 36, fontWeight: 600 } }}
    >
      <ToggleButton value="one">一支队伍</ToggleButton>
      <ToggleButton value="all">所有常见队伍</ToggleButton>
    </ToggleButtonGroup>
  );

  return (
    <Box sx={{ maxWidth: 720, mx: 'auto' }}>
      {view.kind === 'setup' && (
        <PageIntro
          title="模拟对战"
          description="模拟对战做不到完全还原。游戏的公式没有公开，我收集了约 1,800 场战斗详情，让 AI 把公式还原出来。用没参与还原的战斗检验，大约八成能猜对胜负，拿来做参考没问题。"
        />
      )}
      {view.kind !== 'setup' && (
        <Typography component="h1" variant="h1" sx={{ mb: 1.5 }}>
          模拟对战
        </Typography>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>
          模拟失败：{error}
        </Alert>
      )}

      {view.kind === 'setup' && (
        <>
          {teamCard('mine', '我方')}
          <Typography
            aria-hidden="true"
            sx={{ textAlign: 'center', fontFamily: '"Songti SC", STSong, Georgia, serif', fontWeight: 700, color: 'text.disabled', mt: -0.5, mb: 1 }}
          >
            对
          </Typography>
          {setup.mode === 'one' ? (
            teamCard('theirs', '对手', {
              top: modeSwitch,
              footer: (
                <Button variant="text" size="small" onClick={() => setPicking(true)} sx={{ mt: 1, px: 0, minHeight: 32, color: 'primary.dark' }}>
                  从常见队伍里选 ›
                </Button>
              ),
            })
          ) : (
            <Box
              component="section"
              aria-label="对手"
              sx={{ p: 1.5, mb: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper' }}
            >
              {modeSwitch}
              <Typography variant="body2" color="text.secondary">
                对上周淘汰赛里最常见的 {commonTeams.teams.length} 支队伍各打一遍，大约要 10 秒。
              </Typography>
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mx: 0.5, mb: 1.5 }}>
            <Typography variant="body2" color="text.secondary">
              {allDefault ? '加点和红度按默认' : '加点和红度已修改'}
            </Typography>
            <Button variant="text" size="small" onClick={() => setEditing(true)} sx={{ minHeight: 32, color: 'primary.dark' }}>
              修改
            </Button>
          </Box>
          <Button variant="contained" size="large" fullWidth onClick={start} disabled={!ready}>
            开始模拟
          </Button>
        </>
      )}

      {view.kind === 'pair' &&
        (view.result ? (
          <PairResultView result={view.result} onSample={() => showSample(sample.seed)} onBack={back} />
        ) : (
          <GameLoadingPanel label="正在模拟" detail="正在打 400 场…" variant="panel" />
        ))}

      {view.kind === 'all' && (
        <>
          {view.average === null && (
            <Box sx={{ mb: 1.5 }}>
              <GameLoadingPanel
                label="正在模拟"
                detail={`已打完 ${view.done} / ${COMMON_BUILDS.length} 支队伍`}
                variant="inline"
              />
            </Box>
          )}
          <AllResultView
            rows={COMMON_NAMES.map((names, index): TeamRow => ({ names, winRate: view.rates[index] }))}
            average={view.average}
            onPick={pickRow}
            onBack={back}
          />
        </>
      )}

      <CommonTeamDialog open={picking} teams={COMMON_NAMES} onPick={pickCommon} onClose={() => setPicking(false)} />
      <SettingsDialog open={editing} teams={settingsTeams} onChange={changeHero} onClose={() => setEditing(false)} />
      <BattleLogDialog
        open={sample.open}
        log={sample.log}
        busy={sample.open && !sample.log}
        onAnother={() => showSample(sample.seed + 1)}
        onClose={() => setSample((current) => ({ ...current, open: false }))}
      />
    </Box>
  );
};

export default Simulator;
