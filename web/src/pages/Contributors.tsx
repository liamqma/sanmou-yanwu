import { Alert, Box } from '@mui/material';
import UploadLeaderboard from '../components/leaderboard/UploadLeaderboard';
import PageIntro from '../components/common/PageIntro';

const Contributors = () => (
  <Box sx={{ maxWidth: 920, mx: 'auto' }}>
    <PageIntro
      eyebrow="社区战报 · 已停止上传"
      title="战报贡献榜"
      description="感谢每位上传过演武战报的玩家。"
    />
    <Alert severity="info" sx={{ mb: 2 }}>
      战报上传功能已关闭。现在的推荐由神经网络模型给出，不再需要玩家上传战报；以往上传的战报仍在训练数据里，谢谢大家！
    </Alert>
    <UploadLeaderboard />
  </Box>
);

export default Contributors;
