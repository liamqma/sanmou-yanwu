import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import Simulator from '../Simulator';
import { runSimulation } from '../../services/simulatorClient';
import { SIMULATOR_STORAGE_KEY, exampleForm } from '../../services/simulatorForm';
import { theme } from '../../theme/theme';
import type { SimOutput } from '../../sim';

vi.mock('../../services/simulatorClient', () => ({ runSimulation: vi.fn() }));

const hero = (name: string, side: 0 | 1) => ({ key: `${side}_${name}`, name, side, damage: { mean: 12345, p10: 9000, p90: 15000 }, healing: 678, troops: { mean: 4321, p10: 0, p90: 8000 }, dead: 0.25, bySkill: [] });
const output: SimOutput = {
  summary: {
    n: 200,
    p: { attacker: 0.9, defensive: 0.08, draw: 0.02 },
    calibrated: { attacker: 0.8, defensive: 0.16, draw: 0.04 },
    rounds: 3.8,
    heroes: [hero('姜维', 0), hero('貂蝉', 1)],
    bonds: [{ side: 0, name: '某触发缘分', members: ['姜维'], modelled: false }],
    notes: { none: ['未建模战法'], generic: ['决水破敌'] },
  },
  sample: { winner: 'attacker', rounds: 4, log: [{ round: 1, lines: [{ text: '我方·姜维 普通攻击 对方·貂蝉', kind: 'attack' }] }] },
};

const renderPage = () => render(<ThemeProvider theme={theme}><Simulator /></ThemeProvider>);
const slot = (name: string) => within(screen.getByRole('group', { name }));

describe('Simulator', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(runSimulation).mockResolvedValue(output);
  });
  afterEach(() => vi.clearAllMocks());

  test('needs a hero on each side before it runs', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: '战斗模拟' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始模拟' })).toBeDisabled();
    expect(screen.getByText('我方至少需要一名武将')).toBeInTheDocument();
    expect(slot('我方一号位').getByLabelText('战法一')).toBeDisabled();
  });

  test('fills the example, simulates it and shows the estimate with its limits', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '填入示例阵容' }));
    expect(slot('我方一号位').getByLabelText('武将')).toHaveValue('姜维');
    expect(slot('对方三号位').getByLabelText('战法二')).toHaveValue('挫锐折锋');
    expect(within(screen.getByRole('region', { name: '对方' })).getByLabelText('阵型')).toHaveTextContent('箕形阵');
    fireEvent.click(screen.getByRole('button', { name: '开始模拟' }));

    expect(await screen.findByRole('heading', { level: 2, name: '模拟结果' })).toHaveFocus();
    expect(vi.mocked(runSimulation).mock.calls[0][0].sides[0].heroes[0]).toMatchObject({ name: '姜维', slot: 1, skills: ['胜敌益强', '惩前毖后'] });
    expect(screen.getByRole('img', { name: '我方胜 80%，平局 4%，对方胜 16%' })).toBeInTheDocument();
    const mine = within(screen.getByRole('table', { name: '我方武将' }));
    expect(mine.getByRole('rowheader', { name: '姜维' })).toBeInTheDocument();
    expect(mine.getByText('12,345')).toBeInTheDocument();
    expect(screen.getByText(/这是估算，不是游戏里的结算/)).toBeInTheDocument();
    expect(screen.getByText(/还没有建模.*未建模战法/)).toBeInTheDocument();
    expect(screen.getByText(/只按描述文字.*决水破敌/)).toBeInTheDocument();
    expect(screen.getByText(/触发类效果.*某触发缘分/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开一场示例战斗' }));
    expect(screen.getByRole('heading', { level: 3, name: '第 1 回合' })).toBeVisible();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(SIMULATOR_STORAGE_KEY) ?? '{}').form).toEqual(exampleForm()));
  });

  test('restores the stored draft without replacing it by the empty first form', async () => {
    const stored = JSON.stringify({ version: 1, form: exampleForm() });
    localStorage.setItem(SIMULATOR_STORAGE_KEY, stored);
    renderPage();
    await waitFor(() => expect(slot('我方一号位').getByLabelText('武将')).toHaveValue('姜维'));
    expect(localStorage.getItem(SIMULATOR_STORAGE_KEY)).toBe(stored);
    expect(screen.getByRole('button', { name: '开始模拟' })).toBeEnabled();
  });

  test('shows a failure and clears the result when the lineup changes', async () => {
    vi.mocked(runSimulation).mockRejectedValueOnce(new Error('游戏数据加载失败（HTTP 500）'));
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '填入示例阵容' }));
    fireEvent.click(screen.getByRole('button', { name: '开始模拟' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('游戏数据加载失败（HTTP 500）');

    fireEvent.click(screen.getByRole('button', { name: '开始模拟' }));
    expect(await screen.findByRole('heading', { level: 2, name: '模拟结果' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.queryByRole('heading', { level: 2, name: '模拟结果' })).not.toBeInTheDocument();
  });
});
