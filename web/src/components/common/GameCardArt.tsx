import { useState } from 'react';
import { Box, ButtonBase, Typography, type SxProps, type Theme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { GAME_CARD_FALLBACK, getGameAsset, type GameAssetKind } from '../../gameAssets';

interface GameCardArtProps {
  name: string;
  kind: GameAssetKind;
  /** Greyed out, e.g. already placed in a team. */
  disabled?: boolean;
  /** Marks a support pick. */
  support?: boolean;
  onRemove?: () => void;
  /** The portrait alone: no name on a missing image, no marks. */
  artOnly?: boolean;
  testIdPrefix?: string;
  sx?: SxProps<Theme>;
}

/** Local, manifest-backed card portrait that falls back to the card's name. */
const GameCardArt = ({
  name,
  kind,
  disabled = false,
  support = false,
  onRemove,
  artOnly = false,
  testIdPrefix = 'game-card',
  sx,
}: GameCardArtProps) => {
  const entry = getGameAsset(name, kind);
  const [failedAssetPath, setFailedAssetPath] = useState<string | null>(null);
  const fallback = !entry || failedAssetPath === entry.path;

  return (
    <Box
      data-testid={`${testIdPrefix}-${kind}-${name}`}
      data-card-fallback={fallback ? 'true' : 'false'}
      data-card-quality={entry?.quality}
      sx={{
        position: 'relative',
        isolation: 'isolate',
        overflow: 'hidden',
        minWidth: 0,
        width: '100%',
        height: 'auto',
        aspectRatio: '160 / 248',
        border: '1px solid',
        borderColor: entry?.quality === 'purple' ? '#8c67bf' : 'secondary.main',
        borderRadius: '6px',
        bgcolor: '#efe5cf',
        boxShadow: '0 1px 3px rgba(44,41,30,.28)',
        opacity: disabled ? 0.48 : 1,
        filter: disabled ? 'grayscale(.7)' : 'none',
        ...sx,
      }}
    >
      <img
        src={fallback ? GAME_CARD_FALLBACK : entry.path}
        alt={`${name}${kind === 'hero' ? '武将' : '战法'}卡面${fallback ? '（暂缺）' : ''}`}
        loading="lazy"
        width={160}
        height={248}
        onError={() => {
          if (entry) setFailedAssetPath(entry.path);
        }}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: fallback ? 'contain' : 'cover',
        }}
      />
      {!artOnly && fallback && (
        <Typography
          component="span"
          sx={{
            position: 'absolute',
            zIndex: 2,
            left: 0,
            right: 0,
            bottom: 0,
            // Four characters have to fit the narrowest card.
            px: '2px',
            pt: 2,
            pb: 0.5,
            color: '#fff8e8',
            background: 'linear-gradient(180deg, transparent, rgba(7,11,10,.94) 55%)',
            fontSize: 11,
            fontWeight: 800,
            lineHeight: 1.2,
            textAlign: 'center',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {name}
        </Typography>
      )}
      {!artOnly && support && (
        <Box
          component="span"
          sx={{
            position: 'absolute',
            zIndex: 3,
            top: 0,
            left: 0,
            px: 0.5,
            color: '#fffaf0',
            bgcolor: 'rgba(69,108,95,.94)',
            borderBottomRightRadius: 6,
            fontSize: 10,
            fontWeight: 700,
            lineHeight: '16px',
          }}
        >
          援
        </Box>
      )}
      {!artOnly && onRemove && (
        <ButtonBase
          aria-label={`移除${name}`}
          onClick={onRemove}
          sx={{
            position: 'absolute',
            zIndex: 4,
            top: 0,
            right: 0,
            width: 44,
            height: 44,
            alignItems: 'flex-start',
            justifyContent: 'flex-end',
            '&:focus-visible > span': { outline: '2px solid #fff' },
            '&:hover > span': { bgcolor: 'rgba(127,45,28,.95)' },
          }}
        >
          <Box
            component="span"
            sx={{
              m: '3px',
              width: 20,
              height: 20,
              display: 'grid',
              placeItems: 'center',
              borderRadius: '50%',
              color: '#fff',
              bgcolor: 'rgba(8,12,11,.72)',
            }}
          >
            <CloseIcon sx={{ fontSize: 14 }} />
          </Box>
        </ButtonBase>
      )}
    </Box>
  );
};

export default GameCardArt;
