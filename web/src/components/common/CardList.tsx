import type { ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { GameAssetKind } from '../../gameAssets';
import GameCardArt from './GameCardArt';

interface CardListProps {
  kind: GameAssetKind;
  items: string[];
  onRemove?: (item: string) => void;
  /** Support picks: listed first and marked. */
  supportItems?: string[];
  onRemoveSupport?: (item: string) => void;
  /** Empty slots that start an action, e.g. recommending a support pick. */
  actions?: Array<{ label: string; onClick: () => void; disabled?: boolean }>;
  /** Cards shown greyed out. */
  dimmedItems?: ReadonlySet<string>;
  /** Wraps each card, e.g. to make it draggable. */
  wrapCard?: (item: string, card: ReactNode) => ReactNode;
}

/** A grid of card portraits. */
const CardList = ({
  kind,
  items,
  onRemove,
  supportItems = [],
  onRemoveSupport,
  actions = [],
  dimmedItems,
  wrapCard = (_item, card) => card,
}: CardListProps) => {
  const renderCard = (item: string, support: boolean) => {
    const remove = support ? onRemoveSupport : onRemove;
    return (
      <Box key={`${support ? 'support' : 'item'}-${item}`} sx={{ minWidth: 0, position: 'relative' }}>
        {wrapCard(
          item,
          <>
            <GameCardArt
              name={item}
              kind={kind}
              disabled={dimmedItems?.has(item)}
              onRemove={remove && (() => remove(item))}
            />
            {support && (
              <Typography
                component="span"
                sx={{
                  position: 'absolute',
                  zIndex: 3,
                  left: 1,
                  right: 1,
                  bottom: 1,
                  borderRadius: '0 0 5px 5px',
                  color: '#fffaf0',
                  bgcolor: 'rgba(168,57,47,.92)',
                  fontSize: 10,
                  fontWeight: 700,
                  lineHeight: '16px',
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                }}
              >
                ★ 支援
              </Typography>
            )}
          </>
        )}
      </Box>
    );
  };

  return (
    <Box
      data-testid="game-card-list"
      data-card-layout="portrait-grid"
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(56px, 1fr))',
        alignItems: 'start',
        gap: 0.75,
      }}
    >
      {supportItems.map((item) => renderCard(item, true))}
      {actions.map((action, index) => (
        <ButtonBase
          key={`${action.label}-${index}`}
          aria-label={action.label}
          onClick={action.onClick}
          disabled={action.disabled}
          sx={{
            minWidth: 0,
            aspectRatio: '160 / 248',
            border: '1.5px dashed',
            borderColor: 'primary.main',
            borderRadius: '6px',
            color: 'primary.main',
            fontSize: 24,
            opacity: action.disabled ? 0.45 : 1,
            '&:hover': { bgcolor: 'action.hover' },
            '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}
        >
          <span aria-hidden="true">＋</span>
        </ButtonBase>
      ))}
      {/* Cards still on the bench come before the ones already placed. */}
      {[...items.filter((item) => !dimmedItems?.has(item)), ...items.filter((item) => dimmedItems?.has(item))].map(
        (item) => renderCard(item, false)
      )}
      {items.length + supportItems.length + actions.length === 0 && (
        <Typography variant="body2" color="text.disabled" sx={{ gridColumn: '1 / -1', py: 0.5 }}>
          未选择任何内容
        </Typography>
      )}
    </Box>
  );
};

export default CardList;
