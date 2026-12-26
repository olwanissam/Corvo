import { useEffect } from 'react';
import { Character } from './character/Character';
import { assistant } from './core/assistant';
import { startModules } from './core/modules';
import { attention } from './modules/attention';
import { control } from './modules/control';
import { opener } from './modules/opener';
import { presence } from './modules/presence';
import { reminders } from './modules/reminders';
import { today } from './modules/today';
import { Activity } from './ui/Activity';
import { Bin } from './ui/Bin';
import { Visitors } from './ui/Visitors';
import { Applications } from './ui/Applications';
import { Board } from './ui/Board';
import { Chat } from './ui/Chat';
import { Composer } from './ui/Composer';
import { Consider } from './ui/Consider';
import { Findings } from './ui/Findings';
import { Guitar } from './ui/Guitar';
import { Habits } from './ui/Habits';
import { Health } from './ui/Health';
import { History } from './ui/History';
import { Ideas } from './ui/Ideas';
import { Documents } from './ui/Documents';
import { Gallery } from './ui/Gallery';
import { Memory } from './ui/Memory';
import { Releases } from './ui/Releases';
import { SpeechBubble } from './ui/SpeechBubble';
import { FocusBar } from './ui/FocusBar';
import { Toasts } from './ui/Toasts';
import { TourBar } from './ui/TourBar';
import { Balances } from './ui/Balances';
import { Usage } from './ui/Usage';
import { Settings } from './ui/Settings';
import { VoiceSettings } from './ui/VoiceSettings';
import { speaker } from './voice/speaker';

assistant.setVoice(speaker);

/* New capabilities (email, diet, fitness) are added here. */
const MODULES = [today, reminders, attention, presence, control, opener];

export function App() {
  useEffect(() => startModules(MODULES), []);

  return (
    <main className="stage">
      <Character />
      <Board />
      <Findings />
      <SpeechBubble />
      <Chat />
      <Composer />
      <History />
      <Memory />
      <Applications />
      <Consider />
      <Ideas />
      <Documents />
      <Gallery />
      <Releases />
      <Health />
      <Habits />
      <Guitar />
      <Balances />
      <Usage />
      <Settings />
      <VoiceSettings />
      <Activity />
      <Bin />
      <Visitors />
      <Toasts />
      <TourBar />
      <FocusBar />
    </main>
  );
}
