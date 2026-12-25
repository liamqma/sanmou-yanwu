import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import commonTeams from 'virtual:common-teams';
import { formationList } from '../../../sim/engine/formations.mjs';
import PageIntro from '../components/common/PageIntro';
import GameLoadingPanel from '../components/common/GameLoadingPanel';
import SimTeamCard from '../components/simulator/SimTeamCard';
import BattleReportDialog from '../components/simulator/BattleReportDialog';
import {
  AllResultView,
  CommonTeamDialog,
  PairResultView,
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
import type { BattleReportView, PairResult, PairRun, SimTeam } from '../services/simulatorProtocol';
import { storage } from '../utils/storage';
import { useGame } from '../context/GameContext';

const FORMATIONS = formationList().map(({ name, positions }) => ({ name, positions }));
const FORMATION_NAMES = FORMATIONS.map(({ name }) => name);
const HEROES = Object.keys(database.heroes);
const SKILLS = Object.keys(database.skills);
const COMMON_NAMES = commonTeams.teams.map((team) => team.builds[0].heroes.map((hero) => hero.name));
const COMMON_HEROES = commonTeams.teams.map((team) => team.builds[0].heroes);
const COMMON_BUILDS: SimTeam[][] = commonTeams.teams.map((team) =>
  team.builds.map((build) => toSimTeam(teamFromBuild(build.formation, build.heroes)))
);

type View =
  | { kind: 'setup' }
  | { kind: 'pair'; result: PairResult | null; mine: SimTeam; theirs: SimTeam; previous?: PairRun }
  | { kind: 'all'; rates: (number | null)[]; average: number | null; done: number; mine: SimTeam };

const Simulator = () => {
  const { state: { selectedSeason, maxSeason } } = useGame();
  const [setup, setSetup] = useState<SimulatorSetup>(emptySetup);
  const season = setup.season && setup.season <= maxSeason ? setup.season : selectedSeason;
  const [restored, setRestored] = useState(false);
  const [view, setView] = useState<View>({ kind: 'setup' });
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [sample, setSample] = useState<{ open: boolean; seed: number; log: BattleReportView | null }>({
    open: false,
    seed: 1,
    log: null,
  });
  const runRef = useRef(0);
  const lastPair = useRef<PairRun | null>(null);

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

  const ready = teamComplete(setup.mine) && (setup.mode === 'all' || teamComplete(setup.theirs));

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
    runSimulator('pair', { mine, theirs, season }).then((result) => {
      if (run !== runRef.current) return;
      const last = lastPair.current;
      const previous = last && last.result.notes.season === season && JSON.stringify(last.theirs) === JSON.stringify(theirs) &&
        JSON.stringify(last.mine) !== JSON.stringify(mine) ? last : undefined;
      lastPair.current = { mine, theirs, result };
      setView({ kind: 'pair', result, mine, theirs, previous });
    }, fail(run));
  };

  const runAll = (mine: SimTeam) => {
    const run = ++runRef.current;
    setError(null);
    const empty = COMMON_BUILDS.map(() => null);
    setView({ kind: 'all', rates: empty, average: null, done: 0, mine });
    runSimulator('all', { mine, teams: COMMON_BUILDS, season }, (done, _total, team) => {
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

  const showSample = (index: number) => {
    if (view.kind !== 'pair' || !view.result) return;
    const seed = ((index - 1) % view.result.battles) + 1;
    const run = runRef.current;
    setSample({ open: true, seed, log: null });
    const { mine, theirs } = view;
    runSimulator('report', { mine, theirs, seed, season: view.result.notes.season }).then(
      (log) => {
        if (run === runRef.current) setSample((current) => (current.seed === seed ? { ...current, log } : current));
      },
      (failure: Error) => {
        if (run !== runRef.current) return;
        setSample((current) => ({ ...current, open: false }));
        setError(failure.message);
      }
    );
  };

  const changeHero = (key: 'mine' | 'theirs', slot: number, update: (hero: SetupHero) => SetupHero) =>
    setSetup((current) => ({
      ...current,
      [key]: { ...current[key], heroes: current[key].heroes.map((item, index) => (index === slot ? update(item) : item)) },
    }));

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
      onHero={(slot, change) => changeHero(key, slot, change)}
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
          description={setup.mode === 'one'
            ? '双方各进攻 500 场，共模拟 1,000 场。平局按剩兵续战。战斗规则根据实战记录推算，结果供配队参考。'
            : '先快速比较常见队伍，再选一支模拟 1,000 场，查看伤害、治疗和剩兵。'}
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
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mb: 1.5 }}>
            <TextField
              label="模拟赛季"
              select
              size="small"
              sx={{ minWidth: 100 }}
              value={season}
              onChange={(event) => update({ season: Number(event.target.value) })}
            >
              {Array.from({ length: maxSeason }, (_, index) => index + 1).map((value) => (
                <MenuItem key={value} value={value}>S{value}</MenuItem>
              ))}
            </TextField>
            <Typography variant="body2" color="text.secondary">
              {season < 3 ? 'S1、S2 保留普通阵营加成，主公缘分从 S3 开始生效。' : 'S3 起进入问鼎赛季，主公缘分可使对应阵营加成提高 50%。'}
              切换赛季只影响主公缘分，仍可选全部卡牌。
            </Typography>
          </Box>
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
                对战淘汰赛中最常见的 {commonTeams.teams.length} 支队伍。每种配法双方各进攻 60 场，共模拟 120 场。
              </Typography>
            </Box>
          )}
          <Button variant="contained" size="large" fullWidth onClick={start} disabled={!ready}>
            开始模拟
          </Button>
        </>
      )}

      {view.kind === 'pair' &&
        (view.result ? (
          <PairResultView
            result={view.result}
            previous={view.previous}
            onSample={() => showSample(sample.seed)}
            onBack={back}
          />
        ) : (
          <GameLoadingPanel label="正在模拟" detail="正在模拟 1,000 场，含平局续战…" variant="panel" />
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

      <CommonTeamDialog open={picking} teams={COMMON_HEROES} onPick={pickCommon} onClose={() => setPicking(false)} />
      <BattleReportDialog
        open={sample.open}
        report={sample.log}
        busy={sample.open && !sample.log}
        formations={FORMATIONS}
        onAnother={() => showSample(sample.seed + 1)}
        onClose={() => setSample((current) => ({ ...current, open: false }))}
      />
    </Box>
  );
};

export default Simulator;
