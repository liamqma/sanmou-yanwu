import { useState, type SyntheticEvent } from 'react';
import { Autocomplete, TextField, Box } from '@mui/material';
import { usePinyin } from '../../hooks/usePinyin';

interface AutocompleteInputProps {
  items?: string[];
  selectedItems?: string[];
  onAdd: (value: string) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  maxItems?: number | null;
}

/**
 * Reusable autocomplete input with pinyin support
 */
const AutocompleteInput = ({
  items = [],
  selectedItems = [],
  onAdd,
  label,
  placeholder,
  disabled = false,
  maxItems = null,
}: AutocompleteInputProps) => {
  const [inputValue, setInputValue] = useState('');
  const { toPinyin, filterByPinyin } = usePinyin();

  const handleSelect = (_event: SyntheticEvent, value: string | null) => {
    if (value && !selectedItems.includes(value)) {
      if (maxItems && selectedItems.length >= maxItems) {
        return; // Don't add if max reached
      }
      onAdd(value);
      setInputValue('');
    }
  };

  const availableItems = items.filter(item => !selectedItems.includes(item));

  return (
    <Autocomplete
      options={availableItems}
      value={null}
      inputValue={inputValue}
      onInputChange={(_event, newInputValue) => {
        setInputValue(newInputValue);
      }}
      onChange={handleSelect}
      disabled={Boolean(disabled || (maxItems && selectedItems.length >= maxItems))}
      filterOptions={(options, state) => {
        if (!state.inputValue) return [];
        return filterByPinyin(options, state.inputValue).slice(0, 10);
      }}
      renderOption={(props, option) => {
        const { key, ...otherProps } = props;
        const py = toPinyin(option);
        const showPinyin = py !== option.toLowerCase();
        
        return (
          <Box component="li" key={key} {...otherProps}>
            <span style={{ fontWeight: 'bold' }}>{option}</span>
            {showPinyin && (
              <Box component="span" sx={{ ml: 1, fontSize: '0.85rem', color: 'text.secondary' }}>
                ({py})
              </Box>
            )}
          </Box>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={placeholder}
          variant="outlined"
          fullWidth
          sx={{ width: '100%', minWidth: 0 }}
        />
      )}
      noOptionsText={inputValue ? "无匹配结果" : "请输入..."}
    />
  );
};

export default AutocompleteInput;
