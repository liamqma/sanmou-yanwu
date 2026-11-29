import { useEffect, useState, type MouseEvent } from 'react';
import {
  Box,
  Button,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined';
import MenuOutlinedIcon from '@mui/icons-material/MenuOutlined';
import QueryStatsOutlinedIcon from '@mui/icons-material/QueryStatsOutlined';
import RestartAltOutlinedIcon from '@mui/icons-material/RestartAltOutlined';
import SportsEsportsOutlinedIcon from '@mui/icons-material/SportsEsportsOutlined';
import SportsKabaddiOutlinedIcon from '@mui/icons-material/SportsKabaddiOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { TRAINING_BATTLES } from '../../data';
import { brandFont } from '../../theme/theme';

interface HeaderProps {
  currentPath: string;
  hasProgress: boolean;
  onResetProgress: () => void;
}

const DESTINATIONS = [
  { path: '/', label: '对局推荐', Icon: SportsEsportsOutlinedIcon },
  { path: '/simulator', label: '战斗模拟', Icon: SportsKabaddiOutlinedIcon },
  { path: '/analytics', label: '数据洞察', Icon: QueryStatsOutlinedIcon },
  { path: '/contributors', label: '战报贡献榜', Icon: EmojiEventsOutlinedIcon },
];

const Header = ({ currentPath, hasProgress, onResetProgress }: HeaderProps) => {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const menuOpen = Boolean(menuAnchor) && !isDesktop;

  useEffect(() => {
    if (isDesktop) setMenuAnchor(null);
  }, [isDesktop]);

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => setMenuAnchor(event.currentTarget);
  const closeMenu = () => setMenuAnchor(null);
  const resetProgress = () => {
    closeMenu();
    onResetProgress();
  };
  const current = (path: string) => (currentPath === path ? ('page' as const) : undefined);

  return (
    <Box
      component="header"
      sx={{
        minHeight: 52,
        px: { xs: 1.5, sm: 3 },
        display: 'flex',
        alignItems: 'center',
        gap: { xs: 1, md: 3 },
        bgcolor: 'background.paper',
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: { xs: 1, md: 'none' }, minWidth: 0 }}>
        <Box
          aria-hidden="true"
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 30,
            height: 30,
            flex: 'none',
            borderRadius: '5px',
            color: '#fffaf0',
            bgcolor: 'error.main',
            fontFamily: brandFont,
            fontSize: 20,
            fontWeight: 800,
            lineHeight: 1,
          }}
        >
          谋
        </Box>
        <Typography
          component="div"
          sx={{ fontFamily: brandFont, fontSize: 18, fontWeight: 800, letterSpacing: '0.08em', whiteSpace: 'nowrap' }}
        >
          演武参谋
        </Typography>
      </Box>

      <Box
        component="nav"
        aria-label="主要导航"
        sx={{ display: { xs: 'none', md: 'flex' }, alignSelf: 'stretch', gap: 0.5, flex: 1 }}
      >
        {DESTINATIONS.map(({ path, label }) => {
          const active = currentPath === path;
          return (
            <Button
              key={path}
              component={RouterLink}
              to={path}
              aria-current={current(path)}
              sx={{
                px: 1.5,
                borderRadius: 0,
                color: active ? 'text.primary' : 'text.secondary',
                boxShadow: active ? 'inset 0 -3px #a8392f' : 'none',
                '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
              }}
            >
              {label}
            </Button>
          );
        })}
      </Box>

      <Box sx={{ display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 1.5 }}>
        {TRAINING_BATTLES > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
            学自 {TRAINING_BATTLES} 场战报
          </Typography>
        )}
        {hasProgress && (
          <Button color="error" size="small" startIcon={<RestartAltOutlinedIcon />} onClick={onResetProgress}>
            重置
          </Button>
        )}
      </Box>

      <Box component="nav" aria-label="移动导航" sx={{ display: { xs: 'block', md: 'none' }, flex: 'none' }}>
        <Button
          id="mobile-navigation-button"
          aria-controls={menuOpen ? 'mobile-navigation-menu' : undefined}
          aria-haspopup="menu"
          aria-expanded={menuOpen ? 'true' : undefined}
          aria-label="菜单"
          color="inherit"
          variant="text"
          onClick={openMenu}
          sx={{ minWidth: 44, width: 44, height: 44, p: 0, mr: -1, color: 'text.primary' }}
        >
          <MenuOutlinedIcon />
        </Button>
        <Menu
          id="mobile-navigation-menu"
          anchorEl={menuAnchor}
          keepMounted
          open={menuOpen}
          onClose={closeMenu}
          MenuListProps={{ 'aria-labelledby': 'mobile-navigation-button' }}
        >
          {DESTINATIONS.map(({ path, label, Icon }) => (
            <MenuItem key={path} component={RouterLink} to={path} aria-current={current(path)} onClick={closeMenu}>
              <ListItemIcon>
                <Icon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{label}</ListItemText>
            </MenuItem>
          ))}
          {hasProgress && (
            <MenuItem onClick={resetProgress} sx={{ color: 'error.main' }}>
              <ListItemIcon sx={{ color: 'inherit' }}>
                <RestartAltOutlinedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>重置进度</ListItemText>
            </MenuItem>
          )}
        </Menu>
      </Box>
    </Box>
  );
};

export default Header;
