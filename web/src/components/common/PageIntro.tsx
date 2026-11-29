import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

interface PageIntroProps {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
}

const PageIntro = ({ eyebrow, title, description }: PageIntroProps) => (
  <Box component="header" sx={{ mb: 2 }}>
    {eyebrow && (
      <Typography variant="overline" color="error.main" sx={{ display: 'block' }}>
        {eyebrow}
      </Typography>
    )}
    <Typography component="h1" variant="h1">
      {title}
    </Typography>
    {description && (
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 720 }}>
        {description}
      </Typography>
    )}
  </Box>
);

export default PageIntro;
