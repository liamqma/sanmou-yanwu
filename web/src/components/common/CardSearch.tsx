import { useId, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { Box, InputBase, Popper, Typography, useMediaQuery } from '@mui/material';
import type { PopperProps } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import useAutocomplete from '@mui/material/useAutocomplete';
import SearchIcon from '@mui/icons-material/Search';
import GameCardArt from './GameCardArt';
import type { GameAssetKind } from '../../gameAssets';
import { filterByPinyin } from '../../utils/pinyin';

const RESULT_LIMIT = { phone: 5, wide: 10 };
const SIDEWAYS_KEYS: Record<string, string> = { ArrowRight: 'ArrowDown', ArrowLeft: 'ArrowUp' };

const withKey = <E extends object>(event: E, key: string): E =>
  new Proxy(event, { get: (target, prop) => (prop === 'key' ? key : Reflect.get(target, prop)) });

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
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'));
  const limit = isPhone ? RESULT_LIMIT.phone : RESULT_LIMIT.wide;
  const open = focused && query.trim().length > 0;
  const { getRootProps, getInputProps, getListboxProps, getOptionProps, groupedOptions } =
    useAutocomplete<string, false, false, false>({
      id: useId(),
      options: items,
      value: null,
      inputValue: query,
      open,
      disabled,
      autoHighlight: true,
      clearOnBlur: false,
      onClose: (_event, reason) => {
        if (reason === 'escape') setQuery('');
      },
      filterOptions: (options, state) =>
        filterByPinyin(options, state.inputValue).slice(0, limit),
      onInputChange: (_event, value, reason) => {
        if (reason === 'input' || reason === 'clear') setQuery(value);
      },
      onChange: (_event, value) => {
        if (!value) return;
        onPick(value);
        setQuery('');
      },
    });
  const options = groupedOptions as string[];
  const inputProps = getInputProps();
  const rootProps = getRootProps();
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const modified = event.shiftKey || event.altKey || event.metaKey || event.ctrlKey;
    const key = open && options.length > 0 && !modified ? SIDEWAYS_KEYS[event.key] : undefined;
    rootProps.onKeyDown?.(key ? withKey(event, key) : event);
  };

  return (
    <Box {...rootProps} onKeyDown={handleKeyDown} sx={{ minWidth: 0 }}>
      <Box
        ref={setAnchor}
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
          inputProps={{
            ...inputProps,
            'aria-label': label,
            enterKeyHint: 'done',
            autoCorrect: 'off',
            onFocus: (event) => {
              setFocused(true);
              inputProps.onFocus?.(event as FocusEvent<HTMLInputElement>);
              if (
                anchor &&
                window.matchMedia?.('(pointer: coarse)').matches &&
                anchor.getBoundingClientRect().top > 120
              ) {
                anchor.scrollIntoView({ block: 'start', behavior: 'smooth' });
              }
            },
            onBlur: (event) => {
              setFocused(false);
              inputProps.onBlur?.(event as FocusEvent<HTMLInputElement>);
            },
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
          {...getListboxProps()}
          aria-labelledby={undefined}
          aria-label="匹配的卡"
          aria-orientation="horizontal"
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
          {options.map((option, index) => {
            const { key, ...optionProps } = getOptionProps({ option, index });
            return (
              <Box
                component="li"
                key={key}
                {...optionProps}
                aria-label={option}
                sx={{
                  listStyle: 'none',
                  minWidth: 0,
                  p: 0.375,
                  borderRadius: '8px',
                  cursor: 'pointer',
                  '&.Mui-focused': { bgcolor: 'action.selected', boxShadow: 'inset 0 0 0 2px #456c5f' },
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
                  {option}
                </Typography>
              </Box>
            );
          })}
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
