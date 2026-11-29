import type { ReactNode } from 'react';
import { Box, Container } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import Header from './Header';
import { useGame } from '../../context/GameContext';

interface AppLayoutProps {
  children: ReactNode;
}

const AppLayout = ({ children }: AppLayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, dispatch } = useGame();

  const handleResetProgress = () => {
    if (window.confirm('确定要重置全部进度吗？此操作不可恢复。')) {
      dispatch({ type: 'RESET_GAME' });
      navigate('/');
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header
        currentPath={location.pathname}
        hasProgress={Boolean(state.gameState)}
        onResetProgress={handleResetProgress}
      />
      <Container
        component="main"
        maxWidth="xl"
        sx={{ flex: 1, py: { xs: 1.5, sm: 2.5 }, px: { xs: 1.5, sm: 3 }, minWidth: 0 }}
      >
        {children}
      </Container>
    </Box>
  );
};

export default AppLayout;
