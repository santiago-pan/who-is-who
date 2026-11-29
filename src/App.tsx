import { useEffect } from 'react';
import { AppHeader } from './platform/components/AppHeader';
import { useGame } from './games/who-is-who/hooks/game-store';
import { CreateScreen, HomeScreen, JoinScreen } from './games/who-is-who/screens/EntryScreens';
import { RoomScreen } from './games/who-is-who/screens/RoomScreen';

export function App() {
  const screen = useGame((s) => s.screen);
  const init = useGame((s) => s.init);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <>
      <AppHeader />
      {screen === 'home' && <HomeScreen />}
      {screen === 'create' && <CreateScreen />}
      {screen === 'join' && <JoinScreen />}
      {screen === 'room' && <RoomScreen />}
    </>
  );
}
