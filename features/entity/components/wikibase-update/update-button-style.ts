import { keyframes } from '@emotion/react';

const pulse = keyframes`
  0% { box-shadow: 0 0 0 0 rgba(22, 119, 255, 0.45); }
  70% { box-shadow: 0 0 0 10px rgba(22, 119, 255, 0); }
  100% { box-shadow: 0 0 0 0 rgba(22, 119, 255, 0); }
`;

export const updateButtonCss = (hasErrors: boolean) => ({
  fontWeight: 600,
  border: 'none',
  background: hasErrors
    ? 'linear-gradient(135deg, #faad14, #d4380d) !important'
    : 'linear-gradient(135deg, #1677ff, #722ed1) !important',
  animation: `${pulse} 2s infinite`,
});
