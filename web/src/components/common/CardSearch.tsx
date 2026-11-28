import { useId, useState, type ReactNode, type Ref } from 'react';
import { Box, InputBase, Typography } from '@mui/material';
import useAutocomplete from '@mui/material/useAutocomplete';
import SearchIcon from '@mui/icons-material/Search';
import GameCardArt from './GameCardArt';
import type { GameAssetKind } from '../../gameAssets';
import { filterByPinyin } from '../../utils/pinyin';

const RESULT_LIMIT = 10;

interface CardSearchProps {
  /** Cards that can be picked, most likely first. */
  items: string[];
  kind: GameAssetKind;
  onPick: (name: string) => void;
  /** Accessible name of the input. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** Where the next pick goes, shown before the input. */
  target?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * One search box for a run of picks: type a name, its pinyin or its initials,
 * then tap a card or press Enter. The box clears and keeps focus for the next.
 */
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
  const open = query.trim().length > 0;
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
        filterByPinyin(options, state.inputValue).slice(0, RESULT_LIMIT),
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

  return (
    <Box {...getRootProps()} sx={{ minWidth: 0 }}>
      <Box
        sx={{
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
            ...getInputProps(),
            'aria-label': label,
            enterKeyHint: 'done',
            autoCorrect: 'off',
          }}
          sx={{ fontSize: 16, '& input': { py: 1 } }}
        />
      </Box>
      {open && (
        <Box
          component="ul"
          {...getListboxProps()}
          aria-labelledby={undefined}
          aria-label="匹配的卡"
          sx={{
            m: 0,
            mt: 0.75,
            p: 0,
            display: 'grid',
            gridTemplateColumns: { xs: 'repeat(5, minmax(0, 1fr))', sm: 'repeat(10, minmax(0, 72px))' },
            gap: 0.5,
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
      )}
    </Box>
  );
};

export default CardSearch;
