import { Typography, Box, ButtonBase, Alert, LinearProgress } from '@mui/material';
import type { SupportRequest } from '../../hooks/useSupportRequest';

const signed = (value: number): string => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;

export const SupportProgress = ({ request, label }: { request: SupportRequest; label: string }) =>
  request.error ? (
    <Alert severity="error">推荐失败：{request.error}</Alert>
  ) : (
    <Box role="status" sx={{ py: 1 }}>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        正在逐个比较{label}… {Math.round(request.progress * 100)}%
      </Typography>
      <LinearProgress variant="determinate" value={request.progress * 100} />
    </Box>
  );

interface SupportCandidateRowProps {
  name: string;
  gain: number;
  selected: boolean;
  onClick: () => void;
}

export const SupportCandidateRow = ({ name, gain, selected, onClick }: SupportCandidateRowProps) => (
  <Box component="li" sx={{ listStyle: 'none', mb: 0.5 }}>
    <ButtonBase
      onClick={onClick}
      aria-pressed={selected}
      sx={{
        display: 'flex',
        width: '100%',
        px: 1,
        py: 0.5,
        justifyContent: 'space-between',
        gap: 1,
        border: '1.5px solid',
        borderColor: selected ? 'primary.main' : 'divider',
        borderRadius: '8px',
        bgcolor: selected ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Typography component="span" data-testid="support-candidate" sx={{ fontWeight: 700 }}>{name}</Typography>
      <Typography component="span" variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        阵容评分 {signed(gain)}
      </Typography>
    </ButtonBase>
  </Box>
);
