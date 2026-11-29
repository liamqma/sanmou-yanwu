import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AnalysisGrid from '../AnalysisGrid';
import type { CurrentRoundInputs, OptionAnalysis } from '../../../types/game';

const option = (setIndex: number, gap: number, joins: string[] = []): OptionAnalysis => ({
  set_index: setIndex,
  score: -30 + gap,
  gap,
  teams: [
    { heroes: ['刘备', joins[0] ?? '', ''], skills: ['仁德', '', joins[1] ?? '', '', '', ''], strength: 0.512 },
    { heroes: ['关羽', '张飞', '赵云'], skills: ['', '', '', '', '', ''], strength: 0.248 },
    { heroes: ['', '', ''], skills: ['', '', '', '', '', ''], strength: null },
  ],
});

describe('AnalysisGrid', () => {
  const sets = {
    set1: ['A', 'B', 'C'],
    set2: ['D', 'E', 'F'],
    set3: ['G', 'H', 'I'],
  };
  const analysis = [option(0, 0, ['A', '战法乙']), option(1, -1.26), option(2, -0.01)];

  test('shows each set against the best one and the win rates of its lineup', () => {
    render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        selectedIndex={null}
        recommendedIndex={0}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    const cards = screen.getAllByTestId('analysis-set-card');
    expect(cards[0]).toHaveAttribute('data-ai-recommended', 'true');
    expect(cards[1]).not.toHaveAttribute('data-ai-recommended');
    expect(screen.getByTestId('option-score-0')).toHaveTextContent('最优');
    expect(screen.getByTestId('option-score-1')).toHaveTextContent('比最优低1.3');
    // A gap that rounds to 0.0 is a tie.
    expect(screen.getByTestId('option-score-2')).toHaveTextContent('最优');
    expect(screen.getByTestId('option-strengths-0')).toHaveTextContent('选后三队胜率 51% / 25% / —');
  });

  test('shows how likely players are to pick each set without moving the recommendation', () => {
    const { rerender } = render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        preference={{ version: 'preference-v2:0123456789abcdef', probabilities: [0.201, 0.7, 0.099] }}
        selectedIndex={null}
        recommendedIndex={0}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    expect(screen.getByTestId('option-preference-0')).toHaveTextContent('玩家选择概率 20.1%（仅供参考）');
    expect(screen.getByTestId('option-preference-1')).toHaveTextContent('玩家选择概率 70.0%（仅供参考）');
    expect(screen.getByTestId('option-preference-2')).toHaveTextContent('玩家选择概率 9.9%（仅供参考）');
    // Players favour the second set; the model's verdict is untouched.
    const cards = screen.getAllByTestId('analysis-set-card');
    expect(cards[0]).toHaveAttribute('data-ai-recommended', 'true');
    expect(cards[1]).not.toHaveAttribute('data-ai-recommended');
    expect(within(cards[0]).getByText('推荐')).toBeInTheDocument();
    expect(within(cards[1]).queryByText('推荐')).not.toBeInTheDocument();
    expect(screen.getByTestId('option-score-0')).toHaveTextContent('最优');
    expect(screen.getByTestId('option-score-1')).toHaveTextContent('比最优低1.3');

    rerender(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        selectedIndex={null}
        recommendedIndex={0}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );
    expect(screen.queryByTestId('option-preference-0')).not.toBeInTheDocument();
  });

  test('lays out the lineup after the pick with the offered cards in bold', () => {
    render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        selectedIndex={null}
        recommendedIndex={0}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    const lineup = within(screen.getAllByTestId('option-lineup')[0]);
    expect(lineup.getByText('队伍一 · 胜率 51%')).toBeInTheDocument();
    expect(lineup.getByText('A').tagName).toBe('STRONG');
    // Only the offered cards are bold, not what the model moves around them.
    expect(lineup.getByText('战法乙').tagName).not.toBe('STRONG');
    expect(lineup.getByText('刘备', { exact: false })).toHaveTextContent('刘备（仁德）');
    expect(lineup.getByText('队伍三').nextElementSibling).toHaveTextContent('空');
  });

  test('names offered cards the model has never seen', () => {
    render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        unknown={{ heroes: ['E', '不在本轮'], skills: ['A'] }}
        selectedIndex={null}
        recommendedIndex={0}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    expect(screen.getAllByTestId('option-unknown-cards')).toHaveLength(1);
    expect(screen.getByTestId('option-unknown-cards')).toHaveTextContent('模型没见过E，按未知卡估算');
  });

  test('renders all three card groups without a mobile tab switcher', () => {
    render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        selectedIndex={2}
        recommendedIndex={1}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    expect(screen.getByTestId('three-option-grid')).toBeInTheDocument();
    expect(screen.getAllByTestId('analysis-set-card')).toHaveLength(3);
    expect(screen.getAllByTestId(/^game-card-hero-/)).toHaveLength(9);
    expect(screen.queryByTestId('mobile-option-switcher')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '选择本组' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: '已选' })).toBeInTheDocument();
  });
});

describe('AnalysisGrid entry', () => {
  const pool = ['关羽', '张飞', '刘备', '曹操', '孙权', '周瑜', '吕布', '貂蝉', '赵云', '马超'];

  const Entry = ({ itemsPerSet = 3 }: { itemsPerSet?: number }) => {
    const [sets, setSets] = useState<CurrentRoundInputs>({ set1: [], set2: [], set3: [] });
    return (
      <AnalysisGrid
        sets={sets}
        selectedIndex={null}
        onSelectSet={vi.fn()}
        roundType="hero"
        itemsPerSet={itemsPerSet}
        availableItems={pool}
        onUpdateSet={(name, items) => setSets((current) => ({ ...current, [name]: items }))}
      />
    );
  };
  const pick = (query: string) => {
    const input = screen.getByRole('combobox', { name: '输入武将名或拼音搜索武将' });
    input.focus();
    fireEvent.change(input, { target: { value: query } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };
  const cardsIn = (set: number) =>
    within(screen.getAllByTestId('analysis-set-card')[set])
      .queryAllByTestId(/^game-card-hero-/)
      .map((card) => card.getAttribute('data-testid')?.replace('game-card-hero-', ''));

  test('one search box fills the three sets in turn', () => {
    render(<Entry />);

    for (const query of ['gy', 'zf', 'lb', 'cc', 'sq']) pick(query);

    expect(cardsIn(0)).toEqual(['关羽', '张飞', '刘备']);
    expect(cardsIn(1)).toEqual(['曹操', '孙权']);
    expect(cardsIn(2)).toEqual([]);
    expect(screen.getByText('(2/3)')).toBeInTheDocument();
  });

  test('moves on after two cards in the two-hero rounds', () => {
    render(<Entry itemsPerSet={2} />);

    for (const query of ['gy', 'zf', 'lb']) pick(query);

    expect(cardsIn(0)).toEqual(['关羽', '张飞']);
    expect(cardsIn(1)).toEqual(['刘备']);
  });

  test('a tap on a set sends the next picks there', () => {
    render(<Entry />);

    fireEvent.click(screen.getAllByRole('button', { name: '第 3 组空位' })[0]);
    pick('gy');
    expect(cardsIn(2)).toEqual(['关羽']);

    // A card already offered in one set cannot be offered again.
    pick('gy');
    expect(cardsIn(2)).toEqual(['关羽']);
  });

  test('puts the search away when the sets are full and brings it back after a removal', () => {
    render(<Entry itemsPerSet={1} />);

    for (const query of ['gy', 'zf', 'lb']) pick(query);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除张飞' }));
    expect(cardsIn(1)).toEqual([]);
    pick('cc');
    expect(cardsIn(1)).toEqual(['曹操']);
  });
});

describe('AnalysisGrid on a phone', () => {
  const sets = { set1: ['A', 'B', 'C'], set2: ['D', 'E', 'F'], set3: ['G', 'H', 'I'] };
  const analysis = [option(0, -2), option(1, 0), option(2, -1)];
  const matchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = matchMedia;
  });

  test('opens the lineup of the recommended set and folds the others', () => {
    render(
      <AnalysisGrid
        sets={sets}
        analysis={analysis}
        selectedIndex={null}
        recommendedIndex={1}
        onSelectSet={vi.fn()}
        roundType="hero"
      />
    );

    const lineups = screen.getAllByTestId('option-lineup');
    expect(screen.getByRole('button', { name: '收起第2组选后阵容' })).toHaveAttribute('aria-expanded', 'true');
    expect(lineups[1]).toBeVisible();
    expect(lineups[0]).not.toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '展开第1组选后阵容' }));
    expect(screen.getByRole('button', { name: '收起第1组选后阵容' })).toBeInTheDocument();
    expect(lineups[0]).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '收起第2组选后阵容' }));
    expect(screen.getByRole('button', { name: '展开第2组选后阵容' })).toHaveAttribute('aria-expanded', 'false');
  });
});
