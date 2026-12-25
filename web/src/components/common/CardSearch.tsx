import { useId, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { Box, InputBase, Popper, Typography, useMediaQuery } from '@mui/material';
import type { PopperProps } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import SearchIcon from '@mui/icons-material/Search';
import GameCardArt from './GameCardArt';
import type { GameAssetKind } from '../../gameAssets';
import { filterByPinyin } from '../../utils/pinyin';
import { cardName } from '../../data';

const RESULT_LIMIT = { phone: 5, wide: 10 };
const STEP_KEYS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

type PopperModifier = NonNullable<PopperProps['modifiers']>[number];

const sameWidth: PopperModifier = {
  name: 'sameWidth',
  enabled: true,
  phase: 'beforeWrite',
  requires: ['computeStyles'],
  fn: ({ state }) => {
    state.styles.popper.width = `${state.rects.reference.width}px`;
  },
};
const POPPER_MODIFIERS: PopperModifier[] = [sameWidth, { name: 'offset', options: { offset: [0, 6] } }];

interface CardSearchProps {
  items: string[];
  kind: GameAssetKind;
  onPick: (name: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  target?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

const CardSearch = ({
  items,
  kind,
  onPick,
  label,
  placeholder = label,
  disabled = false,
  target,
  inputRef,
}: CardSearchProps) => {
  const id = useId();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'));
  const limit = isPhone ? RESULT_LIMIT.phone : RESULT_LIMIT.wide;
  const open = focused && !disabled && query.trim().length > 0;
  const options = open ? filterByPinyin(items, query, cardName).slice(0, limit) : [];
  const active = Math.min(highlighted, options.length - 1);
  const listId = `${id}-listbox`;
  const optionId = (index: number) => `${id}-option-${index}`;

  const search = (value: string) => {
    setQuery(value);
    setHighlighted(0);
  };
  const pick = (name: string) => {
    onPick(name);
    search('');
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      search('');
      return;
    }
    if (options.length === 0) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      pick(options[active]);
      return;
    }
    if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
    const step = STEP_KEYS[event.key];
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : step
            ? (active + step + options.length) % options.length
            : null;
    if (next === null) return;
    event.preventDefault();
    setHighlighted(next);
  };

  return (
    <Box sx={{ minWidth: 0 }}>
      <Box
        ref={setAnchor}
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
        onClick={() => anchor?.querySelector('input')?.focus()}
        sx={{
          scrollMarginTop: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          minHeight: 48,
          px: 1.25,
          border: '1.5px solid',
          borderColor: 'text.disabled',
          borderRadius: '10px',
          bgcolor: disabled ? 'action.disabledBackground' : 'background.paper',
          '&:focus-within': { borderColor: 'primary.main', boxShadow: '0 0 0 3px rgba(69,108,95,.18)' },
        }}
      >
        <SearchIcon fontSize="small" sx={{ color: 'text.secondary', flex: 'none' }} />
        {target}
        <InputBase
          fullWidth
          placeholder={placeholder}
          inputRef={inputRef}
          value={query}
          disabled={disabled}
          onChange={(event) => search(event.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            setFocused(true);
            if (
              anchor &&
              window.matchMedia?.('(pointer: coarse)').matches &&
              anchor.getBoundingClientRect().top > 120
            ) {
              anchor.scrollIntoView({ block: 'start', behavior: 'smooth' });
            }
          }}
          onBlur={() => setFocused(false)}
          inputProps={{
            role: 'combobox',
            'aria-label': label,
            'aria-autocomplete': 'list',
            'aria-expanded': options.length > 0,
            'aria-controls': options.length > 0 ? listId : undefined,
            'aria-activedescendant': options.length > 0 ? optionId(active) : undefined,
            enterKeyHint: 'done',
            autoComplete: 'off',
            autoCapitalize: 'none',
            autoCorrect: 'off',
            spellCheck: false,
          }}
          sx={{ fontSize: 16, '& input': { py: 1 } }}
        />
      </Box>
      <Popper
        open={open}
        anchorEl={anchor}
        placement="bottom-start"
        modifiers={POPPER_MODIFIERS}
        sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
      >
        <Box
          component="ul"
          id={listId}
          role="listbox"
          aria-label="匹配的卡"
          aria-orientation="horizontal"
          onMouseDown={(event) => event.preventDefault()}
          sx={{
            m: 0,
            p: 0.75,
            display: 'grid',
            gridTemplateColumns: { xs: 'repeat(5, minmax(0, 1fr))', sm: 'repeat(10, minmax(0, 72px))' },
            gap: 0.5,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: '12px',
            bgcolor: 'background.paper',
            boxShadow: 8,
          }}
        >
          {options.map((option, index) => (
            <Box
              component="li"
              key={option}
              id={optionId(index)}
              role="option"
              aria-label={cardName(option)}
              aria-selected={index === active}
              onMouseMove={() => setHighlighted(index)}
              onClick={() => pick(option)}
              sx={{
                listStyle: 'none',
                minWidth: 0,
                p: 0.375,
                borderRadius: '8px',
                cursor: 'pointer',
                '&[aria-selected="true"]': { bgcolor: 'action.selected', boxShadow: 'inset 0 0 0 2px #456c5f' },
              }}
            >
              <GameCardArt name={option} kind={kind} artOnly testIdPrefix="card-search-option" />
              <Typography
                component="span"
                sx={{
                  display: 'block',
                  mt: 0.25,
                  fontSize: 12,
                  fontWeight: 700,
                  lineHeight: 1.25,
                  textAlign: 'center',
                  overflowWrap: 'anywhere',
                }}
              >
                {cardName(option)}
              </Typography>
            </Box>
          ))}
          {options.length === 0 && (
            <Typography
              component="li"
              role="presentation"
              variant="body2"
              color="text.secondary"
              sx={{ listStyle: 'none', gridColumn: '1 / -1', py: 0.75 }}
            >
              无匹配结果
            </Typography>
          )}
        </Box>
      </Popper>
    </Box>
  );
};

export default CardSearch;
