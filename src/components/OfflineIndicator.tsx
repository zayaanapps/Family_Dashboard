import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-ink px-3.5 py-2 text-xs font-medium text-white shadow-md lg:bottom-4 lg:left-auto lg:right-4 lg:translate-x-0"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span className="whitespace-nowrap">Offline mode · Using saved data</span>
    </div>
  );
}
