import { fireEvent, render, screen } from '@testing-library/react';
import CardSearch from '../CardSearch';

const heroes = ['关羽', '甘宁', '诸葛亮', '关银屏', '刘备', '孙权'];

const search = (onPick = vi.fn()) => {
  render(<CardSearch items={heroes} kind="hero" onPick={onPick} label="搜索武将" />);
  const input = screen.getByRole('combobox', { name: '搜索武将' });
  input.focus();
  return { input, onPick };
};
const names = () => screen.queryAllByRole('option').map((option) => option.getAttribute('aria-label'));

describe('CardSearch', () => {
  test('lists nothing until something is typed', () => {
    search();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('finds cards by name, pinyin or initials, best matches first', () => {
    const { input } = search();

    fireEvent.change(input, { target: { value: 'gy' } });
    expect(names()).toEqual(['关羽', '关银屏']);

    fireEvent.change(input, { target: { value: 'liang' } });
    expect(names()).toEqual(['诸葛亮']);

    fireEvent.change(input, { target: { value: '关' } });
    expect(names()).toEqual(['关羽', '关银屏']);
  });

  test('Enter picks the first match, then the box clears and keeps focus', () => {
    const { input, onPick } = search();

    fireEvent.change(input, { target: { value: 'gy' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onPick).toHaveBeenCalledWith('关羽');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('a tap on a card picks that card', () => {
    const { input, onPick } = search();

    fireEvent.change(input, { target: { value: 'g' } });
    fireEvent.click(screen.getByRole('option', { name: '甘宁' }));

    expect(onPick).toHaveBeenCalledWith('甘宁');
    expect(input).toHaveValue('');
  });

  test('Escape clears the box', () => {
    const { input } = search();

    fireEvent.change(input, { target: { value: 'gy' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(input).toHaveValue('');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('puts the matches away while the box is not in use and keeps what was typed', () => {
    const { input } = search();

    fireEvent.change(input, { target: { value: 'gy' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.blur(input);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('gy');

    fireEvent.focus(input);
    expect(names()).toEqual(['关羽', '关银屏']);
  });

  test('says when nothing matches', () => {
    const { input, onPick } = search();

    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('无匹配结果')).toBeVisible();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPick).not.toHaveBeenCalled();
  });
});
