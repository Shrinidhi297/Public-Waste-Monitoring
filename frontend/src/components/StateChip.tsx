import { BinState, REPORT_STATES } from '../lib/constants';
import { AlertCircle, Truck, Camera, CheckCircle2 } from 'lucide-react';

interface StateChipProps {
  state: BinState;
  size?: 'sm' | 'md';
}

export function StateChip({ state, size = 'md' }: StateChipProps) {
  const config = REPORT_STATES[state] || REPORT_STATES.Reported;

  const getIcon = () => {
    switch (state) {
      case 'Reported':
        return <AlertCircle className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />;
      case 'Assigned':
        return <Truck className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />;
      case 'Proof uploaded':
        return <Camera className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />;
      case 'Verified':
        return <CheckCircle2 className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />;
    }
  };

  const getStateStyle = () => {
    switch (state) {
      case 'Reported':
        return {
          bg: 'rgba(255, 122, 69, 0.14)',
          border: 'rgba(255, 122, 69, 0.35)',
          color: '#ff7a45',
        };
      case 'Assigned':
        return {
          bg: 'rgba(62, 198, 255, 0.14)',
          border: 'rgba(62, 198, 255, 0.35)',
          color: '#3ec6ff',
        };
      case 'Proof uploaded':
        return {
          bg: 'rgba(75, 227, 138, 0.14)',
          border: 'rgba(75, 227, 138, 0.35)',
          color: '#4be38a',
        };
      case 'Verified':
        return {
          bg: 'rgba(230, 242, 74, 0.18)',
          border: 'rgba(230, 242, 74, 0.4)',
          color: '#e6f24a',
        };
    }
  };

  const style = getStateStyle();

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium rounded-full border transition-colors ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
      style={{
        backgroundColor: style.bg,
        borderColor: style.border,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full flex-shrink-0"
        style={{ backgroundColor: style.color }}
      />
      <span style={{ color: style.color }}>{getIcon()}</span>
      <span className="font-semibold text-ink">{config.name}</span>
    </span>
  );
}
