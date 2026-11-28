import { Box, Typography } from '@mui/material';
import { getRoundType, ROUND_NUMBERS, TOTAL_ROUNDS } from '../../services/gameLogic';

interface RoundInfoProps {
  roundNumber: number;
}

/** The round's title and where it sits in the ten rounds. */
const RoundInfo = ({ roundNumber }: RoundInfoProps) => (
  <Box
    component="section"
    aria-labelledby="round-title"
    sx={{
      mb: 1.5,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: 2,
      rowGap: 0.75,
    }}
  >
    <Typography id="round-title" component="h1" variant="h1" sx={{ whiteSpace: 'nowrap' }}>
      第 {roundNumber} 轮：选择{getRoundType(roundNumber) === 'hero' ? '武将' : '战法'}
    </Typography>
    <Box
      role="list"
      aria-label={`${TOTAL_ROUNDS} 轮进度`}
      sx={{
        display: 'grid',
        gridTemplateColumns: `repeat(${TOTAL_ROUNDS}, minmax(0, 1fr))`,
        gap: '3px',
        width: { xs: '100%', sm: 360 },
      }}
    >
      {ROUND_NUMBERS.map((round) => {
        const isHero = getRoundType(round) === 'hero';
        const isActive = round === roundNumber;
        const isComplete = round < roundNumber;
        const status = isActive ? '当前' : isComplete ? '已完成' : '未开始';
        return (
          <Box
            key={round}
            role="listitem"
            aria-current={isActive ? 'step' : undefined}
            aria-label={`第 ${round} 轮，${isHero ? '武将' : '战法'}，${status}`}
            sx={{
              height: 22,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 800,
              lineHeight: 1,
              color: isActive ? '#fffdf7' : isComplete ? 'primary.dark' : 'text.secondary',
              bgcolor: isActive ? 'error.main' : isComplete ? 'primary.light' : 'action.disabledBackground',
            }}
          >
            {isComplete ? '✓' : isHero ? '将' : '法'}
          </Box>
        );
      })}
    </Box>
  </Box>
);

export default RoundInfo;
