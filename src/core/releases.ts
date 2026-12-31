/**
 * The release notes: what changed in the assistant, newest first, in the
 * user's words rather than the code's. Every change someone using it would
 * notice gets an entry here in the same commit, added at the top. The page
 * shows them on the "What's new" screen and the assistant is told the latest.
 */

export type ChangeKind = 'new' | 'improved' | 'fixed';

export interface Release {
  /** YYYY-MM-DD, the day it went in. */
  date: string;
  title: string;
  changes: { kind: ChangeKind; text: string }[];
}

export const RELEASES: Release[] = [
  {
    date: '2026-12-31',
    title: 'Documents: what Corvo changed is lit',
    changes: [
      { kind: 'new', text: 'When you ask Corvo to change a document (reword a paragraph, add a section, take one out), the paragraphs he changed or added are lit on the Documents screen for a few seconds, and the text is brought to the first of them if it was out of sight. Then the light fades by itself.' },
      { kind: 'new', text: 'Where he took a paragraph out and put nothing in its place, a dashed line marked "Removed" shows across the gap for the same few seconds.' },
      { kind: 'improved', text: 'If the Documents screen was closed when he made the change, it is lit the next time you open that document. A correction you type yourself is not lit: you know what you changed.' },
    ],
  },
  {
    date: '2026-12-31',
    title: 'Only the cards you ask for',
    changes: [
      { kind: 'new', text: 'Ask Corvo for more than one card at once ("show me just my medications and my tasks") and those are left on the board, with the others put away. "Hide the calendar and the reminders" does the same from the other side. Ask for another to be added, or for everything back, and he does that. It works on the Health, Guitar, Language and Habits screens too, for their parts.' },
      { kind: 'improved', text: 'A card you ask to see now comes up whatever state you left it in: one you had switched off is switched on again, and one folded down to its heading is opened. Before, asking for a card that was switched off showed every card but that one.' },
      { kind: 'improved', text: 'While some cards are put away, their switches above the board are drawn as outlines, and pressing one brings that card back beside the ones on show. Show everything still brings them all back.' },
    ],
  },
  {
    date: '2026-12-31',
    title: 'A language coach, with Spanish',
    changes: [
      { kind: 'new', text: 'A new screen in the Menu, Language, under Life and practice. It teaches Spanish at three levels (beginner, elementary and intermediate), which you pick there along with how many new words a day you want.' },
      { kind: 'new', text: 'Words: the English is shown and you type the Spanish from memory. A word you recall comes back further off each time (a day, three days, a week, and on to three months); one you miss comes back tomorrow, and once more before the review ends. Accents you leave out are pointed out but not counted against you, and the letters your keyboard lacks are a press away.' },
      { kind: 'new', text: 'Listening: short passages at your level, read aloud a sentence at a time by your device\'s own Spanish voice, slower if you ask. The text stays hidden until you want it, with the English under it, and three questions follow.' },
      { kind: 'new', text: 'Talking: press "Talk with Corvo", or just ask him to practise Spanish. He talks with you at your level, puts a mistake right as you go, and when you stop he keeps the corrections and adds the new words you met to your reviews. While it lasts the microphone listens for Spanish, and goes back to your own language when you end it.' },
      { kind: 'new', text: 'Progress: how many words you know, are learning and have not met, the minutes practised each day, and the latest sessions. Reviewing and listening cost nothing to run; only the talking uses the model, as any conversation does. The coach is one of the features in Settings, on unless you switch it off.' },
    ],
  },
  {
    date: '2026-12-31',
    title: 'Documents: the text scrolls by itself',
    changes: [
      { kind: 'improved', text: 'On the Documents screen the text of a document now has its own area to scroll. Its title and buttons stay in place above it, and the list of documents beside it scrolls apart from it, so you can move through either without losing your place in the other.' },
      { kind: 'new', text: 'A new switch among a document\'s buttons, Auto-scroll. With it on, the text moves up slowly by itself when you open a document, at reading pace. Touch the text, or scroll it yourself, and it stops. The switch is kept on each device, and is off until you turn it on.' },
    ],
  },
  {
    date: '2026-12-31',
    title: 'Things that end by themselves, and tasks on Telegram',
    changes: [
      { kind: 'new', text: 'A medication, a repeating task or reminder, or a habit can be given an end: a number of times, a last day, or both, whichever comes first. A course of tablets counts up as you tick each dose ("9 of 30, until 12 Mar" under its name), and comes off the list by itself when it is done. Tell Corvo ("thirty tablets, two a day, until the twelfth"), or press the new arrow button on its row; a habit has the same two fields under Change.' },
      { kind: 'new', text: 'Corvo tells you on Telegram when the last one is ticked, and on the morning of a last day. What has ended goes to the recycle bin for a week, and putting it back brings it back without an end.' },
      { kind: 'new', text: 'Tasks now reach your phone. A task with a time is sent on Telegram at that time, and a task or reminder set for a day with no time (a date, or one day of the week) is sent that day at nine in the morning, with the Done button under it. The hour is yours to pick: Settings, Reminders and quiet hours, Things for the day.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'The demo page can welcome someone by name',
    changes: [
      { kind: 'new', text: 'Add ?for= and a name to the demo page\'s address, such as ?for=Ahmed, and whoever opens that link sees "Welcome, Ahmed." above the headline. It goes with ?day= in the same link: ?day=maya&for=Ahmed. Only a plain name is taken (up to three words, in any script), so the line cannot be made to say anything else, and the name is not stored.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'The demo page shows a different day each time',
    changes: [
      { kind: 'improved', text: 'The demo page had one made-up person, Sam, so it was the same on every visit. It now has ten: a nurse on night shifts, a student, a baker, a teacher, a retired grandmother, a guitarist and others, each in a different city with their own calendar, medication, money and six moments of the day. A visitor is shown one of them, and not the one they saw last time.' },
      { kind: 'new', text: 'A button on the page, "Show someone else\'s day", brings another person at once. The question box answers about whoever is on the screen.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'Pick your clock: 24-hour or 12-hour',
    changes: [
      { kind: 'new', text: 'Settings has a Clock choice under Look: 24-hour (16:30) or 12-hour (4:30 pm). It changes how every time is written: on the Today board, the calendar, the history, the activity log and the other screens, on every device at once.' },
      { kind: 'new', text: 'Reminders, the morning briefing and visitors\' meeting times on Telegram follow the same choice, and Corvo words times that way when he talks. You can also just ask him to switch it. Picking the other clock starts a new conversation.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'A demo page, with a waiting list',
    changes: [
      { kind: 'new', text: 'A page for showing Corvo to people who might want one of their own. It plays six moments from the day of a made-up person, Sam: the morning briefing, telling Corvo something once, a receipt sent as a photo, an idea said in passing, a spoken exchange and a visitor at the door. Beside each, the board, the money or the idea page changes as yours would. Nothing of yours is on it.' },
      { kind: 'new', text: 'Visitors to it can ask a real model a few questions about that made-up day, on the cheaper model and under a cap of its own, a dollar a day unless you set another. When the cap is reached the question box rests until the next day and the rest of the page goes on working.' },
      { kind: 'new', text: 'It ends in a waiting list. Whoever leaves an email address is promised one message when Corvo opens to others. You are told on Telegram, and the Visitors screen lists the addresses, with what the demo answered and spent today, a button to copy them all, and Remove on each. Corvo himself never reads the list.' },
      { kind: 'new', text: 'The page is a small program of its own and is not at a public address until one is set up for it on the server.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'Telegram asks before it removes a photo',
    changes: [
      { kind: 'improved', text: 'The "Remove it" button under a photo on Telegram no longer removes it at once. It turns into two buttons, "Yes, remove it for good" and "No, keep it", and only the yes removes the photo. The buttons under photos you sent earlier ask in the same way.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'Corvo can remove a photo from the gallery',
    changes: [
      { kind: 'new', text: 'Ask Corvo to remove a photo, in the chat or on Telegram, such as one posted by mistake. He tells you which photo he takes you to mean, by its day and what is written about it, and removes it once you say yes.' },
      { kind: 'new', text: 'A removed photo is gone for good, as it is when you delete one on the Gallery screen: it does not go to the recycle bin. So he removes one photo at a time, only when you ask, and nothing at all if the photo and its day do not match.' },
    ],
  },
  {
    date: '2026-12-29',
    title: 'A manner for the visitors\' page, and Corvo working the feature switches',
    changes: [
      { kind: 'new', text: 'On the Visitors screen you can now pick how the assistant on your public page talks to people: Classic, Gen Z or Millennial. A slider from 1 to 5 beside it sets how much of that shows, from a hint to fully; for Classic it runs from formal to warm and a little playful. A line underneath shows what the choice sounds like.' },
      { kind: 'new', text: 'Whatever you pick, the visitors\' assistant does and promises exactly what it did before, what it passes on to you stays in plain words, and it drops the manner for someone who is upset or writing about something serious. Classic in the middle is the page as it has been. A visitor already in a conversation keeps the manner it began with.' },
      { kind: 'fixed', text: 'Corvo can now switch a feature on or off for you when you ask. He was told he could, but the switches had no names he could press; each has one now.' },
    ],
  },
  {
    date: '2026-12-28',
    title: 'Features you can switch on and off',
    changes: [
      { kind: 'new', text: 'Settings has a new part, Features, with a switch for each of twelve things Corvo does: Calendar, Weather, Web search, Finances, Jobs, Documents, To consider, Health, Habits, Guitar, Gallery and the Morning briefing. Switch one off and it is put away whole: its screen leaves the Menu, its card leaves the board, and Corvo no longer does anything with it. Nothing is deleted, and switching it on brings everything back as it was.' },
      { kind: 'new', text: 'What belongs to a feature goes with it. With Guitar off, a reminder to practise the guitar is off its card and is not sent to Telegram, and a guitar habit is off the Habits screen; with Jobs off, the follow-up reminders of your applications are put away. Each switch says underneath what belongs to it. Medications are never put away, and something you add while its feature is off stays in view.' },
      { kind: 'new', text: 'Corvo knows his own settings: which features are on, which are off and what was put away with each. Ask him for something a switched-off feature would do and he says it is off and offers to switch it on, which he can do for you.' },
      { kind: 'improved', text: 'Underneath, what Corvo can do is now built from separate pieces, one for each ability, in place of one long list. You will not see a difference, but a new ability is now added, or one taken out, without touching the others.' },
    ],
  },
  {
    date: '2026-12-27',
    title: 'Receipts read from a photo, and Corvo in the gallery',
    changes: [
      { kind: 'new', text: 'Send Corvo a receipt and he records it: he reads the total, the shop and the date from the picture, puts it in your finances as one expense, and says back what he read so a misreading is caught. On Telegram, send the photo with the word "receipt" under it (or "فاتورة"), or press the new "It\'s a receipt" button under a photo that went to the gallery by mistake.' },
      { kind: 'new', text: 'On the screen, the paperclip now takes pictures too: attach a photo of a receipt, or any picture, and ask about it. It is made small on your device before it is sent, as gallery photos are.' },
      { kind: 'new', text: 'A scan of up to four pages, sent as a PDF with no selectable text, is now looked at instead of being turned away. A picture sent on Telegram as a file is looked at too.' },
      { kind: 'new', text: 'Corvo can find a photo in your gallery by the day it was posted or by what you wrote about it, and tell photos with nothing written apart by looking at them. Tell him the caption for a photo, in the chat or on Telegram, and he writes it on the right one.' },
      { kind: 'new', text: 'Ask to see a photo and the Gallery opens at it; ask on Telegram and he sends it to you with its date and its words.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Speaking over Corvo on a phone, as an experiment',
    changes: [
      { kind: 'new', text: 'On a phone, Settings, Voice now offers "Stop talking when I speak" as an experiment, switched off until you tick it. While Corvo answers, the phone listens for your voice. When it hears you he pauses and listens.' },
      { kind: 'new', text: 'If nothing was said after all, because it was a noise or his own voice from the loudspeaker, he carries on where he stopped within a few seconds, instead of losing the reply.' },
      { kind: 'improved', text: 'What to expect: your first word or two may be missed while the microphone changes hands, so keep talking or say it again. The phone shows its microphone as in use and may play him more quietly. Headphones help. Tapping the microphone still stops him at once.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'A personality for Corvo: Classic, Gen Z or Millennial',
    changes: [
      { kind: 'new', text: 'Settings has a Personality part, where you pick how Corvo talks to you. Classic is him as he has been. Gen Z is casual, quick and deadpan, with the slang of people in their twenties. Millennial is upbeat, wry and a bit self-aware. Each shows a line said in it.' },
      { kind: 'new', text: 'It is his manner of speaking and nothing else. What he writes down for you (tasks, reminders, documents, letters, messages for someone else) stays in plain words, and he puts the manner aside when a matter is serious.' },
      { kind: 'new', text: 'It holds on the screen, on Telegram and when he speaks first. Picking another starts a new conversation.' },
      { kind: 'improved', text: 'The colour themes stay where they were, under Look. A look and a personality are picked separately, so any pair goes together.' },
    ],
  },
  {
    date: '2026-12-26',
    title: "A tidier What's new, Visitors and Usage",
    changes: [
      { kind: 'fixed', text: "What's new lit up every release each time it was opened. Only the ones that are new to you are lit now, with some room around their words." },
      { kind: 'improved', text: "On a phone, each line of What's new has the whole width, with its kind written above it." },
      { kind: 'improved', text: 'History and Activity name a day the same way: Today, Yesterday, then the weekday and the date, with the year only when it is not this one.' },
      { kind: 'fixed', text: 'On Visitors, the explanations under three headings were set far in from the edge, like the message of an empty list. On a phone the state of the door and its button no longer squeeze each other.' },
      { kind: 'fixed', text: 'On Usage, on a phone, a full stop could end up on a line of its own.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Settings in one place',
    changes: [
      { kind: 'new', text: 'A daily spending limit. Set an amount in Settings and Corvo tells you on Telegram the first time a day goes past it. If you choose so, everything then runs on the cheaper model until the next day. Settings shows what today has cost so far.' },
      { kind: 'new', text: 'Quiet hours. Between two times that you set, no reminder is sent on Telegram and Corvo does not speak first. A reminder that came due in them is sent when they end, said as late.' },
      { kind: 'new', text: 'Switches for what Corvo does by himself: speaking first, the key points in History, the morning job search and the nightly review. One switched off is not done until you switch it on again.' },
      { kind: 'new', text: 'Text size: small, normal or large, picked for each device by itself.' },
      { kind: 'new', text: 'Export my data: one button that downloads everything Corvo keeps as a zip file. Your tasks, reminders and medications, his memory, every conversation, documents, photos, logs and settings. The sign-in key and the Google connection are left out.' },
      { kind: 'improved', text: 'The Voice screen is now a part of Settings, so there is one place for all of it. Asking Corvo for the voice settings opens Settings there.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Two new looks: Gen Z and Millennial',
    changes: [
      { kind: 'new', text: 'Settings now starts with Look, where you pick a theme. Gen Z is loud on purpose: a violet night, acid lime for what to do next, neon for the lists, rounder corners and bolder titles. Millennial is quiet and warm: blush, sage and sand on charcoal, with titles in a serif.' },
      { kind: 'new', text: 'Night, the look the app has always had, stays the one it starts with. The theme you pick is kept by the server, so your phone and your computer wear the same one.' },
      { kind: 'improved', text: 'Corvo knows which theme is worn and can open Settings at the look. Every theme was checked for words that read well on their ground.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'A model for each kind of work',
    changes: [
      { kind: 'new', text: 'Settings, in the Menu under The app, lets you pick the model for each kind of work: everyday chat, discussion mode, web searches, the morning job search, job applications, the nightly review, speaking first and the key points in History. Every model your account can use is in the list, with its price, not only the main and the cheaper one.' },
      { kind: 'new', text: 'One left alone keeps doing what it did: most follow the switch on the Usage screen, and speaking first and the key points use the cheaper model. So the everyday talk can run on a cheap model while the work where accuracy matters is given a stronger one.' },
      { kind: 'new', text: 'Web searches can have a model of their own too. The search is then handed to that model, which reads the pages and reports back, and the conversation answers from its report. What it costs has a line of its own on the Usage screen.' },
      { kind: 'improved', text: 'Corvo knows which model does what, can tell you when asked, and can open Settings and point at the list. Changing the choices stays yours.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Key points pinned in History',
    changes: [
      { kind: 'new', text: 'Each conversation in History now carries its key points under the heading: deadlines, dates, contacts, decisions and findings, a line each. They show whether the conversation is open or closed, so what mattered can be found without reading it through.' },
      { kind: 'new', text: 'Pressing a point opens the conversation at the exchange it comes from, marked for a moment. The search finds a conversation by the words of its points too.' },
      { kind: 'new', text: 'The points are picked once a conversation has been over for half an hour, by the cheaper model, one short reading each; small talk is not read at all. Earlier conversations are worked through a few at a time. The cost has a line of its own on the Usage screen, and KEY_POINTS=off in .env stops it.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Your balances on a screen',
    changes: [
      { kind: 'new', text: 'Balances, in the Menu under Life and practice, shows the accounts kept in your expense tracker: what each one holds in its own currency, what that comes to in dollars, and all of them together. The figures are worked out by the tracker itself each time the screen opens, so the two always agree.' },
      { kind: 'new', text: 'Below the accounts is the month: what came in, what was spent and what is left, then the spending by category, largest first, and last month in a line for comparison. Read again fetches the figures afresh.' },
      { kind: 'new', text: 'Corvo can open it when you ask to see your balances, and point at the accounts or the month.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'A still mouth in the text chat',
    changes: [{ kind: 'fixed', text: 'In the text chat his mouth kept moving while an answer was being written, though nothing was being said. It stays shut there now, and moves again when you go back to voice.' }],
  },
  {
    date: '2026-12-26',
    title: 'Documents you write yourself',
    changes: [
      { kind: 'new', text: 'New document, at the top of the Documents screen, opens an empty page to write on: a title and the text. Saved, it is kept with the ones Corvo wrote, to read, correct, copy and download like any other.' },
      { kind: 'new', text: 'Ask Corvo, beside Edit on every document, hands it to him: the screen steps aside and he reads it and says what he thinks. He is told that some documents are your own, and to change one only when you ask him to.' },
      { kind: 'improved', text: 'Correcting a document was already there, under Edit, for the ones he wrote. It works the same for your own.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Saved topics, kept short',
    changes: [
      { kind: 'improved', text: 'The saved topics in the Discuss view are a short list now: the three newest still to be read, one line each with its date. Show all, under them, lists every one, and says how many more are waiting and how many are read.' },
      { kind: 'improved', text: 'Listed in full, they are grouped under the idea each was saved for, with the ones that belong to no idea last, and those already read after those still waiting.' },
      { kind: 'improved', text: 'A press opens a topic to its note. The pages that were found are a second press away, so the list is no longer a wall of links, and opening one topic shuts the one that was open.' },
      { kind: 'new', text: 'A topic marked as read clears itself from the list a week later. It goes to the Recycle bin, where it can be put back for another week, and the Activity screen says so. Put back, it counts as read that day. Topics read more than a week ago are cleared the first time this version starts.' },
      { kind: 'improved', text: 'When Corvo points at a saved topic that is not among the three, the whole list opens so that it can be shown.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'A key on the keyboard for the microphone',
    changes: [
      { kind: 'new', text: 'A key on the keyboard for the microphone: F2. It does what the microphone button does, from anywhere on the page: on hands free, one press to start and one to send; on hold to talk, he listens for as long as it is held. In the text chat it goes back to voice and listens. The button\'s tip and the Voice screen say which key it is.' },
      { kind: 'new', text: 'The key is a setting on the server, MIC_KEY, so it is the same in every browser: a key alone ("F9") or with Ctrl, Alt, Shift or Cmd held ("Ctrl+Space", "Alt+M"), or "off" for none. A key that types, such as a letter by itself, is left alone while you are writing in a box.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'His mouth follows his voice',
    changes: [
      { kind: 'improved', text: 'His mouth now follows his voice. It opens on the loud sounds and shuts in the pauses, where before it went up and down on a timer whatever he was saying, and kept moving through the gaps between sentences. Each sentence of his voice is measured for loudness before it is played, and the mouth keeps to that as it plays.' },
      { kind: 'improved', text: 'It allows for headphones that play late: if you have set a delay on the Voice screen, the mouth is held back by the same amount as the words on the screen, so it matches what you hear.' },
    ],
  },
  {
    date: '2026-12-26',
    title: 'Text chat: type and read, with nothing spoken',
    changes: [
      { kind: 'new', text: 'A text chat. Press the speech-bubble button at the left of the message box and the conversation becomes a column of messages above it: you type, Corvo answers in writing as the words arrive, and nothing is spoken or listened for. Back to voice, at the top of the chat, or the same button again, returns to talking.' },
      { kind: 'new', text: 'The chat opens on today\'s conversation so far, whether it was typed, spoken or sent from Telegram, with the earlier part set a little quieter. What is said by voice is kept in it too, so switching over in the middle of a conversation loses nothing.' },
      { kind: 'new', text: 'It stays on when the page is opened again, on that phone or computer, until you leave it. Leaving gives Corvo his voice back if it was on before. Saying the wake word, or asking him to unmute, also leaves it.' },
      { kind: 'new', text: 'Corvo can switch it himself when asked ("switch to text", "let\'s just type", "back to voice"), and he is told when a message came by text chat, so he may answer a little more fully than he would aloud.' },
      { kind: 'improved', text: 'While the chat is on, the buttons for his voice and the microphone leave the message box, which gives more room to type on a phone. On a narrow phone the buttons are a little smaller on voice, to make room for the new one.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'The toolbar, the Menu and eleven screens redrawn',
    changes: [
      { kind: 'improved', text: 'Today, Discuss and Menu are drawn as one control in three parts, not three separate buttons. The Menu carries a small arrow that turns over when it is open, since it opens a list and the other two are switches.' },
      { kind: 'improved', text: 'The switches for which cards show (Date, Calendar, Medication, Tasks, Reminders) are grey: filled when the card shows, an outline when it does not. The bright colour stays with the three main buttons.' },
      { kind: 'improved', text: 'The Menu has a little more room round its groups, lighter group names, and on a phone a thin line between one group and the next.' },
      { kind: 'improved', text: 'On Health and Habits a panel is set apart by its shade alone, without an outline inside the outlined screen, and is named in plain letters like the Today cards. The small labels (Weight, BMI, Conditions) are no longer in capitals.' },
      { kind: 'improved', text: 'In the list of latest entries on Health, Remove is a quiet word and not a button on every line. With a mouse it appears when you point at a line.' },
      { kind: 'improved', text: 'A day that was not done is a faint block, on the week of training and on a habit\'s calendar, where it used to be an empty outline. The days before a habit began are fainter still.' },
      { kind: 'improved', text: 'Guitar follows Health: its parts are named at the same size, the chords to pick from and the six strings of the tuner are blocks of shade with the outline kept for the one in use, and "flat", "sharp", "ahead" and "behind" are no longer in capitals.' },
      { kind: 'improved', text: 'In the Gallery a month is named quietly ("December 2026") so the photos lead. Post and Save are the filled buttons, the others are plain pills, and a photo being written about sits on a plain panel, not a tinted one.' },
      { kind: 'improved', text: 'Jobs, Documents and To consider follow the other screens. A job or an idea is a block of shade without an outline, the buttons are pills, and the filled one is the one that finishes what you came to do: Prepare the application, Copy text, Save, Discuss.' },
      { kind: 'improved', text: 'Section names ("Found for you", "Requests" on Visitors, the dates on What\'s new) are written as they are said, not in small capitals. On To consider a stage\'s name keeps its colour, and the coloured bar down the side of each idea is gone, since the name above already says it.' },
      { kind: 'improved', text: 'On To consider, List and Map are one grey control with the part in use lighter. The labels on an idea\'s page (What it is, Open questions, Plan) are no longer in capitals, and a phase of the plan is a block of shade whose count turns green when it is finished.' },
      { kind: 'improved', text: 'A found job no longer has a tint and a coloured edge: "Found for you" above it says what it is. The idea map sits on a plain ground without an outline.' },
      { kind: 'improved', text: 'Memory, History, Activity and the Recycle bin follow the other screens. A thing remembered and a past conversation are blocks of shade without an outline, and a conversation no longer lights up when it is open.' },
      { kind: 'improved', text: 'In History, what Corvo answered is a grey bubble and not a white card, so a long conversation does not glare, and the notes of what was done along the way ("Searched the web") are grey too: they are not buttons.' },
      { kind: 'improved', text: 'On Memory, Add is the one filled button and stays grey until there is something to add. Review now is a plain pill, and the cross that forgets a thing is grey until pointed at.' },
      { kind: 'improved', text: 'In Activity and the Recycle bin, Undo and Restore are plain pills, who made a change is said in bold and not in colour, and the last change of a day has no line under it. The choice of whose changes to show is blocks of shade with the outline kept for the one chosen.' },
      { kind: 'fixed', text: 'A long change in Activity or the Recycle bin broke onto a new line well before it reached the Undo or Restore button. It uses the whole row now.' },
      { kind: 'fixed', text: 'On a phone, the box for telling Corvo something to remember was squeezed to a few letters wide by the list of kinds beside it. The kind has a row of its own there now.' },
      { kind: 'fixed', text: 'Under a found job, how old the posting is and when it was found ran together ("posted 3 days agoFound 22 Dec"). There is a dot between them now.' },
      { kind: 'fixed', text: 'On a phone, the settings of the morning search and the buttons under a found job were squeezed until their words broke onto three lines. They go onto a second row now, and a related idea\'s name is shown whole where it used to be cut off.' },
      { kind: 'fixed', text: 'On a phone, the list of guitar sessions put each day so close to the session above that it read as belonging to it. Each session now has its day over it and a line between it and the next.' },
      { kind: 'fixed', text: 'On a phone, the figures in the Health profile are one to a row, so "Goal weight" no longer breaks in two, and the form for a new habit is laid out in rows.' },
      { kind: 'fixed', text: 'A habit\'s line of standing ("Forming · 48 of 100") no longer breaks after the dot, and a trend pushed to a second line starts at the margin. On a phone the button to mark the day sits under the name.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'One look for the app and the visitors\' page',
    changes: [
      { kind: 'improved', text: 'The app is now drawn from the same short list of colours, type sizes, corners and spacing as the visitors\' page, so the two read as one. Sizes that differed by a hair from screen to screen are now the same.' },
      { kind: 'improved', text: 'The typeface is the one your device uses for its own screens, as on the visitors\' page.' },
      { kind: 'improved', text: 'The headings inside a screen are quiet grey now. The bright colour is kept for what can be pressed and what is switched on, and a toolbar button that is on is tinted as well as outlined.' },
      { kind: 'improved', text: 'Under a finger, a row of the Menu and the cross that closes a screen are full-size targets, and the small buttons on every screen share one height.' },
      { kind: 'improved', text: 'The Today cards are quieter. Each is named in plain letters in its own colour, a tick is a ring that fills with that colour, and a card at rest shows one field: the time and the repeat button appear once you start writing.' },
      { kind: 'improved', text: 'With a mouse, the buttons on a row (repeat, important, remove) wait until you point at the row. A star or a repeat that is switched on stays in sight. On a phone they are always there.' },
      { kind: 'fixed', text: 'The line of explanation above the tracker on the Visitors screen was indented like a chat bubble.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'The visitors\' page redrawn, a tracker for their requests, and what they say of the page',
    changes: [
      { kind: 'improved', text: 'The page your visitors see has been redrawn. It is light or dark with their device, a sheet in the middle of a wide screen and the whole of a phone\'s, and it keeps the line being written above a phone\'s keyboard.' },
      { kind: 'improved', text: 'Both languages are always in sight on it, as English and العربية side by side, and a line under the message field says that either can be written. Visitors had not seen that the page speaks Arabic.' },
      { kind: 'improved', text: 'Reading aloud is now a switch with its name beside it and a line saying what it does, and every reply has a Listen button of its own. Visitors had not understood the old Read aloud button.' },
      { kind: 'new', text: 'The page offers two ways to begin, "Leave a message" and "Ask for a meeting", and marks a request passed on with a card that says what happens next.' },
      { kind: 'new', text: 'After a request, the page asks the visitor whether it was easy to use, with room for a word. What they answer reaches you on Telegram and on the Visitors screen, without their name, and Corvo never reads it.' },
      { kind: 'new', text: 'A tracker on the Visitors screen. Every request shows where it has got to, and moves on by itself: a meeting you accept is upcoming until its time and held after it, and one you do not answer lapses when none of its times is left. Press a stage to see only those requests.' },
      { kind: 'new', text: 'Anything still waiting for you after a day is brought up once on Telegram, between nine in the morning and nine at night.' },
      { kind: 'new', text: 'The tracker counts, for each of your links over the last 30 days, how many conversations were begun, how many requests were left and how many meetings you accepted. These are numbers only, and stay after the requests themselves are deleted.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'A meeting by phone goes on your calendar too',
    changes: [
      { kind: 'improved', text: 'When you accept a meeting from a visitor who left a phone number, it now goes on your Google Calendar as well as setting the reminder to call, with a Google Meet link that you are given to send them yourself, since there is no address for Google to write to. It used to set the reminder alone.' },
      { kind: 'new', text: 'A meeting accepted before this, or while the calendar could not be reached, has a "Put it on my calendar" button on the Visitors screen until its time has passed.' },
      { kind: 'fixed', text: 'Updates stopped arriving, without a word, after the repository was given a new name on GitHub. The server now follows a repository to its new name, and sends a Telegram message when an update has waited twenty minutes for its checks.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'A front page for the public door, ready for search',
    changes: [
      { kind: 'new', text: 'The front page, the privacy policy and the terms carry what search engines and AI search look for: a description, the page\'s own address, a picture and title for when the link is shared, and a short machine-readable account of what Corvo is. There is a sitemap, and an llms.txt file that says the same in plain words for language models.' },
      { kind: 'improved', text: 'Your private app now tells every search engine to stay out, its sign-in page included.' },
      { kind: 'new', text: 'The bare address of the visitors\' site now has a front page that says what Corvo is, what the site is for and how a Google account is used, with links to the privacy policy and the terms. It used to say only that the link was not active.' },
      { kind: 'improved', text: 'That page, the privacy policy and the terms may be read by search engines and by Google\'s reviewers; visitors\' links stay closed to them.' },
      { kind: 'new', text: 'You can put a line of your own on that front page: it is written on the Visitors screen, and left empty the page says nothing of you.' },
      { kind: 'fixed', text: 'Corvo could not be spoken over in a page that had been open since before an update: the piece that listens for your voice is renamed by every update, and the old one was gone when the page came to ask for it. Earlier pieces are now kept for a month, and that one is fetched as the page opens. Load the page again once after this update.' },
      { kind: 'improved', text: 'Speaking over Corvo. The part that listens for your voice while he talks now keeps itself running where the browser had stopped it, starts a second way when the first fails, and the app notes, in numbers only and never in words or sound, whether it could hear you. Where he still talks over you, those notes show why.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'Corvo can write to your Google Calendar',
    changes: [
      { kind: 'new', text: 'Ask Corvo to put something on your calendar ("dentist on Thursday at three", "block Friday morning for the report", "gym every Monday at six") and he adds it to your Google Calendar. With no end time it lasts an hour; with no time at all it lasts all day.' },
      { kind: 'new', text: 'He can move or change an event ("move the dentist to Friday at ten", "rename it", "it is at the clinic now") and take one off. Of an event that repeats, only the day you name changes.' },
      { kind: 'new', text: 'If what you add overlaps something already there, he tells you. If an event has guests, he asks before changing or cancelling it, because Google emails them.' },
      { kind: 'improved', text: 'An event he adds or changes shows on the Today board at once, without waiting for Google to bring its calendar feed up to date.' },
      { kind: 'improved', text: 'This uses the Google Calendar connection made on the Visitors screen. The privacy page now says what that permission is used for.' },
    ],
  },
  {
    date: '2026-12-25',
    title: 'A morning briefing, and an Ideas board that keeps itself current',
    changes: [
      { kind: 'new', text: 'Each morning at 08:00 Corvo sends you one Telegram message with the day: the weather, what is on your calendar, the medications and reminders still to do, the tasks due today or overdue, and how each habit stands for the week, gym days included. Parts with nothing in them are left out.' },
      { kind: 'new', text: 'You can ask Corvo to move it ("send my morning briefing at seven"), to stop it or start it again, or to send today\'s now.' },
      { kind: 'new', text: 'Corvo now knows everything that has been built in him, not only the last three updates: the latest in full and all the earlier ones by title. Ask him for something he already does and he will say so and do it.' },
      { kind: 'new', text: 'His Ideas board keeps to what is not built yet. After each update he compares the board with what was released, crosses off any idea that has been built, and tells you which one came off. You can also tell him an idea or a fix is done and he will cross it off. What comes off goes to the recycle bin for seven days.' },
      { kind: 'improved', text: 'The briefing is put together from what Corvo already holds, without asking the model, so it costs nothing to send. If the server was off at its time it still goes out when it is back, up to four hours late.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'Quicker to open, lighter while it waits',
    changes: [
      { kind: 'improved', text: 'The app\'s files are now sent compressed and kept by your browser. Opening it for the first time after an update downloads about 190 KB where every opening used to download 740 KB, and until the next update it downloads next to nothing.' },
      { kind: 'improved', text: 'The first time a phone or computer uses voice it has to fetch the engine that hears when you start and stop speaking. That download went from 17 MB to under 5 MB.' },
      { kind: 'improved', text: 'The page itself is now always asked for afresh, so an update shows as soon as you open or reload it.' },
      { kind: 'improved', text: 'While Corvo is only standing by he is drawn 30 times a second instead of 60, which looks the same and leaves the phone less to do. He is drawn at the full rate again the moment he listens, speaks, moves or you move the pointer.' },
      { kind: 'improved', text: 'Longer answers from the server, such as the history, are sent compressed too, and so are the files of the visitors\' page.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'A privacy policy and terms for the public page',
    changes: [
      { kind: 'new', text: 'The public address now has a privacy policy at /privacy and terms of service at /terms. Google asks for both links before it lets you publish the app that connects your calendar. They say what the visitors\' page and the calendar connection actually do with what they are given, and can be read without a link.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'Accepting a meeting now reaches the visitor',
    changes: [
      { kind: 'new', text: 'When you accept a visitor\'s meeting and they gave an email address, the meeting goes on your Google Calendar with a Google Meet link, and Google sends them the invitation. Connect your calendar once on the Visitors screen; until then nothing is sent and you are told so.' },
      { kind: 'new', text: 'A visitor can now ask for a meeting with a phone number instead of an email address. Accepting it sets a reminder to call them at that time. The reminder shows the number only; their name and what they wrote stay on the Visitors screen.' },
      { kind: 'new', text: 'The page your visitors see has a Read aloud button. With it on, the assistant\'s replies are spoken by the visitor\'s own phone or computer, in English or Arabic, so it costs nothing and no voice service is involved. It is off until they press it.' },
      { kind: 'improved', text: 'After you accept, on the screen or on Telegram, you are told what happened: where the invitation went, that a reminder was set, or why nothing could be sent. A meeting whose invitation did not go out has a button to send it.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'Steadier on a phone, and screens that close by themselves',
    changes: [
      { kind: 'fixed', text: 'On a phone the first try at speaking after opening the app could hear nothing, so you had to try twice. Now, for the first eight seconds, a listening that stops with nothing heard is started again by itself. This was built from your report and could not be tried on an iPhone here, so say if it still happens.' },
      { kind: 'fixed', text: 'Replies that showed in the bubble with no sound. On a phone the sound may only be started inside a touch, and the phone takes it away at a call, at the lock screen and sometimes after listening. It is now started again inside every touch, and when it cannot be started he says so on the screen (Tap or click anywhere so you can hear me) and speaks from the start at your touch.' },
      { kind: 'improved', text: 'Locking the phone or switching to another app while he is listening ends the message there and sends what was heard, so nothing is left on the screen listening that cannot hear. Tap the microphone when you come back.' },
      { kind: 'improved', text: 'The watch that tells you on Telegram when Corvo is not online now also checks the public address of the door for visitors, not only that its program is running.' },
      { kind: 'new', text: 'A screen he opens by himself to show what he changed closes again by itself, about eight seconds after he has finished speaking, with a line along its top running out meanwhile. Touch the screen and it stays. Screens you asked for stay, and so do Documents, Jobs and Guitar, which are there to be read or worked in.' },
      { kind: 'new', text: 'The wake word can now be switched on on a phone, in the Voice settings. It is an experiment there: it works only while the page is open and in front, the phone shows its microphone as in use, and it lets go of the microphone whenever he listens or speaks.' },
      { kind: 'new', text: 'On an iPhone the Voice settings have a new switch, Speak even when the phone is on silent. An iPhone on silent also silences his voice; with the switch on, his voice is played the way music and video are. Also an experiment.' },
      { kind: 'improved', text: 'The browser tab and the name a phone gives the page when you add it to the home screen now say Corvo, not Companion.' },
      { kind: 'improved', text: 'When listening hears nothing or a reply makes no sound, the server now notes how and on which browser, in numbers and a word and never what was said, so that what still goes wrong can be traced.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'A public door for visitors',
    changes: [
      { kind: 'new', text: 'You can now hand people a link where an assistant answers for you. It talks with the visitor in English or Arabic, takes their name, how to reach them and what they want, and then passes on either a message or a request for a 30-minute online meeting. It tells them you have been notified, promises nothing in your name, and sends them no confirmation.' },
      { kind: 'new', text: 'It is a separate program that sees nothing of yours: no tasks, money, health or memory. All it knows about you is the name and the line or two you write for it on the new Visitors screen. It does only those two things and declines everything else.' },
      { kind: 'new', text: 'Every request reaches you on Telegram at once. A meeting request comes with a button for each time the visitor offered, shown on your clock, and one to decline. Accepting records it and gives you their address to write to; putting it on your calendar is the next step to be built.' },
      { kind: 'new', text: 'The Visitors screen, in the Menu under Corvo, lists what was left, makes the links (one per person or place, each of which you can take back on its own), lets you block a sender, and has a switch that closes the door altogether. It shows what the door has spent today.' },
      { kind: 'new', text: 'It is kept cheap and hard to flood: it runs on the cheaper model with a cap of 3 US dollars a day, after which visitors get a plain form instead. Each visitor has a limit on messages, a short wait between them and at most two requests; each address a few conversations a day. Someone with a meeting request waiting, or a meeting still ahead, cannot ask for another, whatever name they give, but can still leave a message.' },
      { kind: 'new', text: 'What visitors write is never shown to Corvo, so nothing a stranger types can steer him. Requests are deleted 30 days after they are dealt with.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'Heard from the first word',
    changes: [
      { kind: 'fixed', text: 'Corvo\'s first words after the page opened were shown but not heard. A browser plays no sound on a page nobody has clicked, tapped or typed in yet, which is every page just opened: on a new device, after signing in, or when he speaks first or is woken by voice. He now says so on the screen ("Tap or click anywhere so you can hear me") and holds his words for up to 12 seconds; at your touch he says them from the start, aloud. With no touch they pass in writing, as before.' },
      { kind: 'fixed', text: 'A spoken message could be sent while you were still speaking, mostly on a phone. There the recogniser hears one stretch at a time, and the moment it takes to start listening again was being counted as your silence. The wait for your last word now starts from when it can hear again. On a computer, a voice still sounding keeps the message open across the short gaps between words, and a recogniser that stops answering in mid-sentence is started afresh.' },
      { kind: 'improved', text: 'How each spoken message ended (after how long a pause, with how many restarts; numbers only, never your words) is now written to the server\'s log, so a message that is still cut short can be looked up and explained.' },
      { kind: 'new', text: 'The app has an icon: a small robot face in the browser tab, on the sign-in page, and on a phone\'s home screen when the page is added there.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'A recycle bin',
    changes: [
      { kind: 'new', text: 'Nothing you remove is gone at once. A removed task, reminder, medication, memory, idea, document, habit, saved topic, health entry or guitar session lies in the Recycle bin for 7 days, whoever removed it: you on a card, Corvo, or a message on Telegram. It is in the Menu, under Activity.' },
      { kind: 'new', text: 'Each thing in the bin says what it is, when and by whom it was removed and how long it has left, with a Restore button that puts it back as it was. A task that was a step of an idea\'s plan goes back into the plan where it stood. You can also ask Corvo ("what did I remove today?", "put the bank task back").' },
      { kind: 'new', text: 'After 7 days a removed thing is cleared for good: it leaves the bin, the copy kept for putting it back is deleted, and its line on the Activity screen loses its Undo. Photos, job applications and money records do not go to the bin.' },
      { kind: 'improved', text: 'A saved topic you remove can now be brought back, which it could not before. And the Undo a card offers just after a removal puts a step back into its plan as well as onto the card.' },
    ],
  },
  {
    date: '2026-12-24',
    title: 'What he points at is shown by itself',
    changes: [
      { kind: 'fixed', text: '"Scroll down" with a screen open moved the wrong thing: the list of a card on the day\'s board, lying under the screen, most often the Medication card. Scrolling now moves the screen in front of you and nothing behind it.' },
      { kind: 'new', text: 'When Corvo points at a part of a screen ("show me the cardio charts", "go to my medications"), that part is now shown by itself and the rest of the screen is put away, so what he means is all there is to look at. The same goes for a card of the day\'s board, and for something inside a part: a medication he points at leaves the Medication card alone on the board.' },
      { kind: 'new', text: 'Show everything brings the rest back: a button at the foot of the screen, or the dashed switch after the cards\' own. Asking Corvo for the whole screen does it too, and so does closing the screen. On a tour each part is alone while he speaks of it, and everything returns when the tour ends.' },
    ],
  },
  {
    date: '2026-12-23',
    title: 'Pausing an idea',
    changes: [
      { kind: 'new', text: 'An idea on the To consider board can be paused: set aside for now without being dropped. Open it and press Pause at the foot of its page, or tell Corvo ("set that one aside while I study"). It keeps its stage and everything on its page, and moves to a Paused part of the board, above the dropped ones.' },
      { kind: 'new', text: 'Pausing a project takes the open tasks of its plan off your Tasks card, so that they stop asking for attention, and keeps them with the idea. "Pick up again" on its page, or telling Corvo, puts the idea back among the others and the tasks back as they were.' },
      { kind: 'new', text: 'A paused idea can say why, or what it is waiting for, in the box at the top of its page. Corvo sees that it is paused and does not bring it up or suggest work on it until you do. On the map it is still shown, fainter.' },
    ],
  },
  {
    date: '2026-12-23',
    title: 'A wake word of your own is listened for',
    changes: [
      { kind: 'fixed', text: 'A wake word model of your own, put in the .wake folder and named in the settings file, was ignored when Corvo ran the way it runs day to day, so he went on answering to "Hey Jarvis". The two settings are now read there too. Reload the page after a restart for it to pick up the new phrase.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'One medication, several doses',
    changes: [
      { kind: 'new', text: 'A medication taken more than once a day, such as eye drops in the morning and at night, can be one entry with a dose at each time. Its row on the Medication card shows its name once and a tick for each dose, and each is ticked off by itself. The card counts what is left in doses.' },
      { kind: 'new', text: 'To make one: press the + on a medication\'s row and give the time of the other dose, or tell Corvo ("the eye drops are at eight in the morning and ten at night"). He can also turn two entries you already have into one. A dose is taken off with the small × beside it, which shows when you point at the dose; down to one dose, it is an ordinary once-a-day medication again.' },
      { kind: 'new', text: 'Each dose is reminded at its own time, spoken on the page and sent on Telegram, and the Done button under a Telegram reminder ticks that dose alone. Telling Corvo "I took the night drops" does the same.' },
      { kind: 'new', text: 'A day counts as taken in the Health figures, and for a habit tied to the medication, once every dose of that day is ticked.' },
      { kind: 'new', text: 'It needs one new file run in the Supabase SQL editor, supabase/migrations/0008_doses.sql. Run it before making the first such medication: until it is run, a list with a several-dose medication in it cannot be saved to the cloud and is kept on the computer running Corvo.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'Photos and updates over Telegram',
    changes: [
      { kind: 'new', text: 'Send Corvo a photo on Telegram and it goes straight into your Gallery, dated the moment it arrives, with whatever you wrote under it as its caption. You do not need to open the app. He answers to say it is in, with a "Remove it" button in case it was not meant for the gallery.' },
      { kind: 'new', text: 'To add or change the words afterwards, reply to the photo or to his message about it: what you write becomes the caption. A photo sent with nothing written is added all the same, and he asks for a caption by reply.' },
      { kind: 'new', text: 'Telegram makes a photo small on the way, and that small copy is the one kept, so nothing needs resizing. Send it as a photo, not as a file: a file arrives whole, and he will ask for it again as a photo. Several photos sent together are added one by one, and only the first carries the caption. No model is asked for any of this, so posting a photo costs nothing.' },
      { kind: 'new', text: 'When something is added to Corvo or changed in him, he tells you on Telegram what it is, in the words of these notes. The message comes from the running app once the change is live in it, not when the change is written, and each entry is sent once.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'The week starts on Saturday',
    changes: [
      { kind: 'fixed', text: 'Corvo counted a week from Monday, so a gym session on Saturday or Sunday was put at the end of the week before, and "this week" came out wrong. A week now runs Saturday to Friday everywhere it is counted: training days on the Health screen, each habit\'s days this week, the habit calendars, and what Corvo is told when he reads your health or habits. Nothing you logged has changed, only which week each day is counted in.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'A gallery',
    changes: [
      { kind: 'new', text: 'There is a Gallery in the Menu, under "Life and practice". Press "Add a photo", pick one, and write a caption or a few lines about the day. Each photo is dated the moment you post it, and the gallery runs by date, newest first, under the month it belongs to. Press a photo to see it large with everything you wrote; from there you can change the words, step to the one before or after, or delete it.' },
      { kind: 'new', text: 'Photos are made small before they leave your phone or computer: a copy 1600 pixels on its longer side and a thumbnail for the grid, in place of the original, which is never uploaded and weighs many times as much. Shrinking a photo also drops what the camera wrote into the file, such as where it was taken.' },
      { kind: 'new', text: 'Captions and their dates go into the database, and the pictures into a private storage folder beside it that only your account can read. This needs one new file run in the Supabase SQL editor, supabase/migrations/0007_photos.sql. Until it is run, the gallery works and is kept on the computer running Corvo.' },
      { kind: 'new', text: 'Corvo can open the Gallery when asked. He does not see the photos or read what you wrote about them.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'Sign in with Google',
    changes: [
      { kind: 'new', text: 'Corvo can be opened with your Google account in place of a password. The sign-in page shows Google\'s own button, and only the one account you name in the settings gets in: any other Google account is turned away, and so is the old password. A browser stays signed in for 30 days, as before.' },
      { kind: 'new', text: 'It takes two lines in the .env file: a client ID you create once, free, in the Google Cloud console, and the address of the account allowed in. Until both are there, signing in works as it did. The steps are in .env.example.' },
    ],
  },
  {
    date: '2026-12-22',
    title: 'Pounds at the day\'s rate',
    changes: [
      { kind: 'fixed', text: 'Amounts in Egyptian pounds were converted at about 5 to the dollar, roughly a tenth of the real rate. The only pound rate on record was one worked out from a single bank statement row, and nothing had ever fetched a real one. Corvo now gets the day\'s rates the first time your finances are read each day, from the free service the expense tracker\'s own "Fetch latest" button uses, and stores them where that app reads them, so both show the same figures.' },
      { kind: 'improved', text: 'It covers pounds, shekels and the currency of any account you have, and any other currency you name when recording a payment. A rate you type into the expense tracker yourself still comes first. If the service cannot be reached, the last rate stored is used, and Corvo is told where each rate came from and its date, so he can say when one is doubtful.' },
    ],
  },
  {
    date: '2026-12-18',
    title: 'Done means off the list',
    changes: [
      { kind: 'improved', text: 'A task or a reminder you tick leaves its card, so Tasks and Reminders show only what is still to do. It stays ticked for a moment, so you can see what you pressed, and then folds away. The same happens when Corvo ticks one for you, or you do it from Telegram.' },
      { kind: 'new', text: 'Nothing is lost: each card says how many are done today ("3 done") under its list. Press that to see them again, ticked, and to untick one you pressed by mistake; press it again to put them away. Corvo can do the same when asked, and when he points out something that is already done, the done ones come back so you can see it. The Medication card is unchanged: what you have taken stays on it, ticked.' },
      { kind: 'fixed', text: 'Reminders are in the order you will meet them. Today\'s come first, by the time on them, whether they repeat every day, are dated today or are left over from an earlier day; those with no time follow, and reminders for later days come last, each day in turn. Before, any reminder without a date stood above every dated one, so a 16:00 one could sit above a 09:30 one.' },
    ],
  },
  {
    date: '2026-12-18',
    title: 'Cards you can fold and move',
    changes: [
      { kind: 'new', text: 'The cards on the Today board fold. Press the name of Calendar, Medication, Tasks or Reminders and the card folds down to its heading, which still says how many are left, so the card under it comes into view. Press the name again to open it. You can also ask Corvo to fold one or open it.' },
      { kind: 'new', text: 'The cards can be moved. Drag one by its heading, or by the dots at the end of it, and drop it where the line shows: higher or lower in its column, or across on the other side of Corvo. The date card moves too. With the keyboard, the arrow keys move a card while its dots have the focus, and Escape puts a card you are carrying back.' },
      { kind: 'improved', text: 'The Menu is in groups. Its thirteen screens used to be one long list; they now stand under four headings: Work and ideas (Jobs, Documents, To consider), Health and practice (Health, Habits, Guitar), Corvo (Memory, History, Activity, his ideas) and The app (Voice, Usage, What\'s new). On a wide screen the groups sit two abreast, so the whole menu is in view at once.' },
      { kind: 'new', text: 'What you folded and where you put each card is kept in this browser, so the board looks the same the next time you open it. When Corvo points out a task or a reminder inside a folded card, the card opens to show it.' },
    ],
  },
  {
    date: '2026-12-17',
    title: 'Passing the time',
    changes: [
      { kind: 'new', text: 'On standby Corvo now does something every so often instead of only blinking: he has a cigarette (and blows a smoke ring he is rather pleased with), drinks a coffee, yawns, whistles, puts headphones on and nods along, follows a fly that ends up on his nose, or stretches his neck. They come in a new order each round, and he puts whatever it is away the moment you speak, write or poke him.' },
      { kind: 'new', text: 'The Voice settings have an "On standby" section: a switch to turn this off, and a button for each one to watch it now. With your system set to reduce motion he stays still.' },
      { kind: 'new', text: 'When an answer takes more than a second or so, he fills the wait with a short "hmm" or "let me see" in his own voice instead of silence, and says he is still on it when it takes much longer. Quick answers get none, about one wait in four gets none either, and the same sound is not made twice running. It needs his voice to be on and can be switched off in the Voice settings, under "While he thinks".' },
    ],
  },
  {
    date: '2026-12-17',
    title: 'Documents',
    changes: [
      { kind: 'new', text: 'Corvo can write things out in full and keep them. Ask for a letter, a motivation letter, a statement, a plan or a long message, and it is written as a document and opens on the screen for you to read, instead of being described or read aloud. On Telegram it is sent to you: as a message when it fits in one, as a text file when it is longer.' },
      { kind: 'new', text: 'A Documents screen in the Menu lists everything he has written for you, the latest first, with your résumé on file at the end. Each one shows its length in characters and words, counted the way a form counts them, and can be copied, downloaded as a text file, corrected by hand or removed.' },
      { kind: 'new', text: 'Ask for changes and he replaces the document with a new version; the earlier text can be brought back with Undo. When you have corrected a document yourself, he reads it again before changing it, so your corrections are kept. "Show me the letter" opens it for reading.' },
      { kind: 'fixed', text: 'He had said a letter was "saved as a text file" when nothing had been written or kept anywhere: he had no way to keep a text. He now has one, and his instructions say never to speak of saving, writing or sending anything that no action of his actually did.' },
    ],
  },
  {
    date: '2026-12-16',
    title: 'Less like using an app',
    changes: [
      { kind: 'improved', text: 'You no longer have to switch to discussion mode for Corvo to work on an idea with you. In everyday talk too, when you start thinking an idea through, he notes it or picks it up from your board, its page appears beside him where the day\'s cards would be, and he keeps that page as you talk. What he looks up for it is saved and listed with it without asking first. Discussion mode is still there for when you want him to think harder and at more length.' },
      { kind: 'new', text: 'The talk can move from one idea to another. When he starts working on a different idea, that one takes the place beside him and the conversation carries on. Reading another idea to compare, or noting a new one in passing, leaves the page where it is.' },
      { kind: 'new', text: 'Everything Corvo changes now shows on the screen by itself, instead of only being said. What is in front of you lights up where it stands: the task on its card, the idea beside him, a memory when the Memory screen is open. Anything out of sight raises a notice, and that now includes your ideas, saved topics, job applications, guitar practice and settings, which used to change silently.' },
      { kind: 'new', text: 'Every notice has a Show button that takes you to the thing that changed and lights it up, next to Undo.' },
      { kind: 'improved', text: 'When you ask Corvo where something he noted is, he is told to open that very thing for you (a memory, an idea, a saved topic), and to ask which you mean when he cannot tell, instead of showing you his first guess again.' },
      { kind: 'new', text: 'Corvo can speak first. When you come back to the page after a few hours away he may open with a line of his own: how something you planned went, what is still open today, or a thread you left hanging. It happens twice a day at most, never at night, and often he finds nothing worth saying. If the wake word is on, he listens for your answer. You can switch it off in the Voice settings, under Speaking first.' },
      { kind: 'improved', text: 'He waits longer before answering when your sentence is still setting something up, such as "and suppose that I can start right away", instead of taking the pause as the end. If he still comes in too early, pick a longer pause in the Voice settings.' },
      { kind: 'fixed', text: 'A job search run a second time on the same day no longer sends "nothing new" to your phone again.' },
      { kind: 'fixed', text: 'The Memory screen did not show something remembered while it was open until you closed and opened it again.' },
    ],
  },
  {
    date: '2026-12-15',
    title: 'A discussion that keeps its idea',
    changes: [
      { kind: 'fixed', text: 'When you talked an idea through in discussion mode without opening it from the board first, Corvo noted it as a seed and then only talked: its page stayed empty until you told him to fill it. Now the idea he notes, or one already on your board that he reads, becomes the idea in discussion by itself. Its page appears beside him, the conversation carries on, and he writes what it is, why it matters, the open questions and the decisions as you go.' },
      { kind: 'new', text: 'What he looks up on the web for the idea in discussion and saves to dig into is tied to that idea. It is listed on the idea\'s page under Reading, on the board and beside him, and the saved topic says which idea it is for. He can tie a topic saved earlier to an idea when you ask, and you can untie one on the idea\'s page.' },
      { kind: 'fixed', text: 'Corvo is now told plainly never to say he saved, noted or added something unless he did it in that same reply, and to say so when a save did not go through. On the cheaper model he may still slip now and then; the Activity screen shows what was really done.' },
    ],
  },
  {
    date: '2026-12-15',
    title: 'Corvo can tell you what he costs',
    changes: [
      { kind: 'new', text: 'Ask Corvo what he has cost you, today, this week or this month, or where the money went, and he answers from the same log the Usage screen shows. He can say what each kind of work took (everyday conversation, discussion mode, applications, the nightly review, the job search) and how much went on starting conversations as against carrying them on. It works by voice and on Telegram.' },
      { kind: 'new', text: 'He also knows which of the two models he is thinking with and what each costs, so you can ask him that too. Switching between them is still yours to do on the Usage screen.' },
      { kind: 'new', text: 'His figures are estimates from list prices, as on the Usage screen. He cannot see your actual bill or the credit left on the account, and says so when you ask what is left.' },
      { kind: 'fixed', text: 'His instructions still said he could not see your fitness data, from before the Health screen existed. They now say what is true: he has the training, cardio and weight you tell him about, and not what you eat or readings from a watch.' },
    ],
  },
  {
    date: '2026-12-15',
    title: 'Reminders on your phone, and notices that clear in one go',
    changes: [
      { kind: 'new', text: 'A medication or reminder that has a time is now sent to your Telegram at that time, so your phone tells you even when the app is closed. It needs Telegram to be linked and the server to be running; one that came due while the server was off is still sent, marked as late, if it is under an hour old.' },
      { kind: 'new', text: 'Each of those messages has a Done button. Press it and the item is ticked off for the day, without a reply from Corvo and without using any credit.' },
      { kind: 'new', text: 'When more than one notice is on screen, a Skip all button above them dismisses every one at once. It only clears them from view; nothing is undone.' },
      { kind: 'improved', text: 'A notice now stays as long as it takes to read: about six seconds for one line, up to ten when it lists several changes. Before, every notice stayed nine seconds. The offer to show you something ("Wants to show you…") now waits ten seconds, where it used to wait twenty.' },
    ],
  },
  {
    date: '2026-12-15',
    title: 'Choose the model Corvo thinks with',
    changes: [
      { kind: 'new', text: 'The Usage screen now has a switch between two models: the main one, Opus 5.5, and a cheaper one, Haiku 5.5, which costs thirty to forty times less. Whichever you pick does everything (conversation, discussion mode, writing applications, the nightly review, the morning job search) from your next message on. Changing it starts a new conversation.' },
      { kind: 'improved', text: 'Opus 5.5 is now the default for everything. Everyday conversation used to run on Sonnet 5.5, so an everyday message now costs about twice what it did unless you pick the cheaper model.' },
      { kind: 'improved', text: 'Which two models those are can be changed in .env (MODEL_MAIN and MODEL_CHEAPER). The old MODEL_EVERYDAY and MODEL_CAREFUL settings no longer do anything.' },
      { kind: 'improved', text: 'The cost log knows Haiku 5.5\'s prices, so the Usage screen stays right whichever model is in use.' },
    ],
  },
  {
    date: '2026-12-15',
    title: 'To consider: a board for your own ideas',
    changes: [
      { kind: 'new', text: 'A new screen, To consider, in the menu: a board for ideas of your own. Type a line at the bottom, or just say it in passing ("I have been thinking I could…") and Corvo notes it as a seed. Say more about it later and he adds it to the same idea.' },
      { kind: 'new', text: 'Every idea has a page: what it is, why it matters, open questions, decisions with their dates, and loose thoughts not yet worked in. You can write on it yourself, and each part saves as you leave it.' },
      { kind: 'new', text: 'Press Discuss on an idea, or say "let us talk through my bread stall", and discussion mode comes on with that idea loaded. Its page sits beside Corvo and fills in as you talk: he writes down what it is, takes a question off when you answer it and records the answer as a decision.' },
      { kind: 'new', text: 'An idea moves through stages: seed, exploring, shaped, then a project, or dropped on purpose with the reason kept so you do not wonder later. Say "make it a project" and he gives it tasks grouped into the phases of a plan. Those are ordinary tasks on your Today board; ticking one there fills the plan, and each phase shows how far along it is.' },
      { kind: 'new', text: 'Ideas that bear on each other can be tied together, with a few words on how. The Map button draws the whole board as a map: a dot for each idea coloured by its stage, a line between related ones, and a ring that fills as a project\'s tasks get done. Pick a dot to see where it stands, tie it to another, open its page or discuss it.' },
      { kind: 'new', text: 'An idea you have not touched for three weeks is brought up by Corvo, once, so you can grow it or let it go. No more than one a week, and never while you are thinking another through.' },
      { kind: 'new', text: '"Take me through my ideas" gives the narrated tour of the board, and "show me the bicycle idea" opens that one.' },
      { kind: 'improved', text: 'The old Ideas screen, which lists abilities Corvo lacks and are worth building, is now called Corvo\'s ideas, so that his and yours are not confused.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'A second go at a string, and a conversation that got stuck',
    changes: [
      { kind: 'improved', text: 'The chord check no longer moves on from a string that did not ring. A muffled or wrong string stays the one to pick: it shows what was heard, gives you a moment to put the finger right, and listens to it again, up to three times, before going on to the next.' },
      { kind: 'fixed', text: 'A string caught twice in quick succession, by a strum across it or the pick coming back, was taken as that string and the next one. For half a second after a string has rung, nothing more is listened for.' },
      { kind: 'fixed', text: 'Speaking over Corvo while he was pressing something on the screen could break the conversation: every message after it failed with "I can\'t reach my brain right now" until the app was restarted. A reply that is cut off now leaves nothing behind, and should a conversation ever be refused like that again, he starts a fresh one by himself.' },
      { kind: 'fixed', text: 'After a reply was spoken over, the presses of the next one waited up to nine seconds each behind the ones that had been cut. They now go to the screen at once.' },
      { kind: 'fixed', text: 'When you spoke over the sentence that was to start a guitar drill, the drill never started but Corvo believed it had. He is now told it did not, and starts it again if you still want it.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'Corvo can press things for you',
    changes: [
      { kind: 'new', text: 'Corvo can now work the controls on a screen, not only open it. "Start the tuner", "check my G chord", "set the tempo to 80 and stop calling the chords", "set my guitar aim to 20 minutes", "sort my tasks by name", "track chess as a habit": he presses the button, flips the switch, picks from the list or fills in the box, as your hand would. It works on every screen, and what he pressed lights up for a moment so you can see it.' },
      { kind: 'new', text: 'Ask "what is the tempo set to" or "what can I press here" and he looks at the screen in front of you and tells you.' },
      { kind: 'new', text: 'Anything that removes, sends or undoes something is not pressed until you have said yes to it.' },
      { kind: 'new', text: 'A guitar drill started by voice begins listening the moment he stops talking. To get him back, say the wake word, press Stop, or just stop playing: after half a minute of silence the drill stops by itself, he says so, and his microphone opens again.' },
      { kind: 'fixed', text: 'He said "the tuner is open" when he had only opened the Guitar screen and could not press Start. He now reports only what a press on the screen really did, and says so when it did not work.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'The guitar coach speaks up',
    changes: [
      { kind: 'new', text: 'The guitar coach now talks while you play, and only when there is something worth saying. In the tuner he tells you a string is flat or sharp and which way to turn it, and when it is in tune, so you can keep your eyes on the pegs. Playing along, he says so if a chord comes out wrong twice, if you keep rushing or dragging and by about how much, when you are back on the click, and at eight and sixteen clean bars.' },
      { kind: 'new', text: 'When a drill ends he says how it went: which string of the chord did not ring and what usually fixes it (and when the same string fails again, or rings at last), whether a minute of changes beat your best, how many chords were right. He also says when you reach your minutes for the day.' },
      { kind: 'new', text: 'These remarks come from simple rules on this computer, not from the AI, so they are quick and add nothing to the bill beyond the voice. They are kept with the session, and "Ask Corvo how it went" on the Guitar screen (or just asking him) has him sum up the practice from them.' },
      { kind: 'new', text: 'The last remark is also shown on the screen, for when the voice is muted. To practise without remarks, untick "The coach speaks up while you play", or tell him to switch the coach off.' },
      { kind: 'new', text: 'Like the rest of the listening, this has only been tried on computer-made guitar sound so far. If he speaks too often, too seldom or at the wrong moments on your guitar, say so and the rules can be adjusted.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'Posting dates on found jobs',
    changes: [
      { kind: 'new', text: 'The morning job search now finds out when each posting was published. Anything more than 7 days old, or marked closed, expired or filled, is left out before the list is sent, and the message says how many were left out.' },
      { kind: 'new', text: 'Each job in the Telegram list and on the Jobs screen says how old its posting is ("posted 3 days ago"), or that the page gave no date. A find that has been waiting on the Jobs screen until its posting is over a week old is marked as one that may have closed.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'Tasks by day',
    changes: [
      { kind: 'improved', text: 'The task list is now read under headings: Overdue, Today, Tomorrow, This week, Later and No date. Within a day the important ones come first. A weekly task sits under the day it is next due, so a plan like the week\'s gym split reads in order.' },
      { kind: 'new', text: 'A task past its date is shown at the top under Overdue with the day it was due, until you tick it.' },
      { kind: 'new', text: 'The A–Z button on the Tasks card sorts the list by name instead, and remembers your choice.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'Guitar practice coach',
    changes: [
      { kind: 'new', text: 'A Guitar screen, in the menu or by asking ("open the guitar screen", "open the tuner"). It listens to your guitar through the microphone and works everything out on this computer. No AI does the listening, and nothing you play is recorded or sent anywhere: only the scores are kept.' },
      { kind: 'new', text: 'Tuner: pick one string and it shows the note, how many cents flat or sharp it is, and which way to turn the peg.' },
      { kind: 'new', text: 'Chord check: choose a chord (E minor, A minor, C, G, D, A, E or D minor), hold it and pick its strings one at a time. On a drawing of the chord, each string turns green if it rings, amber if it is muffled and red if it is the wrong note. Press a string\'s name to try that one again.' },
      { kind: 'new', text: 'One-minute changes: pick two chords and it counts you in, then counts every change you make in a minute and keeps your best for each pair.' },
      { kind: 'new', text: 'Play along: a metronome at the tempo you choose, with Corvo calling out the next chord. A marker shows whether each strum landed ahead of the click or behind it, it says if you are rushing or dragging, and each chord is ticked when it was the one called.' },
      { kind: 'new', text: 'Freestyle: strum whatever you like. It shows the note or chord and your tempo, and makes no comment.' },
      { kind: 'new', text: 'Progress: the minutes you practised each day against your aim (15 a day unless you change it), your best changes for each pair of chords, and your latest sessions. Five minutes of drills in a day counts as practised and marks your Guitar habit by itself. Ask "how is my guitar going" and he can tell you.' },
      { kind: 'new', text: 'While a part of the Guitar screen is listening, Corvo\'s own microphone is closed, so the guitar is not taken for speech. It opens again when you press Stop.' },
      { kind: 'new', text: 'So far the listening has only been tried on computer-made guitar sound, not on a real guitar in a real room. If the tuner or the chord check misreads yours, say so and it can be adjusted.' },
    ],
  },
  {
    date: '2026-12-14',
    title: 'Habit rings',
    changes: [
      { kind: 'new', text: 'Each habit has a small ring in the toolbar, beside the heart. The ring fills with how strong the habit is, and its picture lights up once you have done it today. To start with there are two, the gym and cardio, which count the workouts and the runs you already log on the Health side.' },
      { kind: 'new', text: 'Add your own by asking ("track guitar every day", "track reading three times a week") or on the Habits screen. Tell Corvo when you have done one ("I practised guitar", "did my Duolingo yesterday"), on the screen or on Telegram, or tie the habit to a reminder or task so that ticking it off counts.' },
      { kind: 'new', text: 'Pressing a ring opens the Habits screen at that habit: its level (new, forming, steady or strong), whether it is rising or slipping, this week against its target, and a calendar of the last ten weeks. Press a day on the calendar to fill it in or clear it, which is how days from before today are added.' },
      { kind: 'new', text: 'Strength is not a streak. It leans on the recent weeks, so one missed day dips it a little and never resets it, a day of rest that was due costs nothing, and doing the habit never lowers it.' },
      { kind: 'new', text: 'Ask "how are my habits going" and he can say which are solid and which are slipping. "Open my habits", "show me my guitar habit" and "take me through my habits" work as on the other screens.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'He can take you through any screen',
    changes: [
      { kind: 'new', text: 'Tours now work on every screen with something to go through: Health, What\'s new, Usage, History and the day\'s cards, as well as Ideas, Memory, Jobs, Activity and the saved topics. Ask "take me through my health" or "what\'s new, one by one" and he lights each part as he speaks of it. Slower, faster, pause, go back, next and stop work as before.' },
      { kind: 'new', text: 'Every screen is made of named parts he can go straight to: "show me the cardio charts", "go to my medications", "highlight the reminders". He can also point at one release note, one day of costs, one past conversation or one entry of the activity log.' },
      { kind: 'improved', text: 'Those same names make each part of a screen a landmark, so a screen reader can list them and jump from one to the next.' },
      { kind: 'improved', text: 'After he opens a screen, scrolls or finishes a tour, the microphone stays open through about 45 seconds of silence instead of closing after a few, so you can read before you answer. Tap the microphone to close it sooner.' },
      { kind: 'fixed', text: 'When he had done what you asked but found no words for it, he said "I don\'t have anything to say to that." He now says "Done."' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'A Health screen',
    changes: [
      { kind: 'new', text: 'A Health screen, opened from the heart in the toolbar, from the Menu, or by asking ("open my health"). At the top is one vitality score out of 100 with the four things it is made of: training, medication, cardio and weight, each with the reason for its figure. The heart in the toolbar carries the score.' },
      { kind: 'new', text: 'You log by talking, on the screen or on Telegram: "chest and triceps today, ran 10 minutes", "I weighed 74 this morning", "went to the gym yesterday". Saying a thing twice does not count it twice, and anything logged can be removed on the screen or undone from Activity.' },
      { kind: 'new', text: 'A profile with your height, your weight with its trend and BMI, a goal weight if you set one, and your conditions. Tell Corvo, or type them on the screen.' },
      { kind: 'new', text: 'Each daily medication on the Medication card gets a row of the last fourteen days, taken or missed. The count starts from today, because ticks were not kept from one day to the next before.' },
      { kind: 'new', text: 'Training days this week against your target, cardio as two small charts (minutes and running speed) measured against your first day of it, with a day\'s run and walks added up so that a short walk never counts against you, and a body seen from the front and the back that lights up the muscles you trained and fades them over five days.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Corvo takes you through a list',
    changes: [
      { kind: 'new', text: 'Ask Corvo to walk you through your ideas, your memories, your job applications, the activity log or your saved topics ("go through my ideas") and he opens the screen, scrolls to each one in turn at a calm pace, lights it up and says a sentence about it. The screen moves to an item just before he speaks of it, so what you hear and what you see stay in step.' },
      { kind: 'new', text: 'While he does, say "slower", "faster", "pause", "continue", "go back", "next" or "stop", or press the same on the small bar at the bottom of the screen. He stops talking to listen, does it at once and carries on. The pace you choose is remembered. Anything else you say is taken as a new message and ends the tour.' },
      { kind: 'new', text: '"Scroll down", "scroll up", "to the top" and "to the bottom" move whichever list is open, a page at a time, at an easy glide.' },
      { kind: 'improved', text: 'A tour takes in twenty things at most, and he offers to carry on with the rest. The words for the tour itself ("slower", "pause" and the others) are handled on the page and cost nothing; the telling costs about a cent for twenty items.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'He speaks as the screen opens',
    changes: [
      { kind: 'improved', text: 'When you ask Corvo to open a screen, he used to open it and then go quiet for three to four seconds before speaking. The screen was opened first and only then was he asked for his words. Now he says them along with opening it, so you hear him as the screen appears.' },
      { kind: 'improved', text: 'Those replies also cost less: opening a screen now takes one request to the model instead of two.' },
      { kind: 'improved', text: 'Before something slow, such as a web search or preparing a job application, he may say a short line first ("Let me look that up") so the wait is not silent.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'One message at a time, and a livelier screen',
    changes: [
      { kind: 'fixed', text: 'In a spoken conversation, a new message could repeat what you had said before it ("close the screen I want to look at you now okay that\'s good…"), so Corvo answered old sentences again. If you spoke again before he had started to answer, your last message was put back in the box in front of the new words. Now the box starts empty every time and each message holds only what you just said.' },
      { kind: 'fixed', text: 'When you speak before he has answered, he is told what he was in the middle of and what he had already done for it, so he finishes the thought without doing anything twice.' },
      { kind: 'new', text: 'The interface moves. Notices slide in from the corner and shrink away; tasks, reminders, memories, ideas and saved topics grow in when added and fold away when removed, and a tick eases its line through the words; the day\'s cards, the screens in the Menu and the Menu itself open and close with a quick slide instead of popping. Everything takes a quarter of a second or less.' },
      { kind: 'new', text: 'If your device is set to reduce motion, none of that moves: things appear and disappear at once, as before.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Corvo can work the screen',
    changes: [
      { kind: 'new', text: 'Ask Corvo to open or close any screen and he does it: Today, Discuss, History, Activity, Memory, Jobs, Ideas, Usage, the Voice settings or What\'s new ("open my jobs", "show me the activity log", "close that"). It is made for talking: with a screen open the message box is covered, but he still hears you.' },
      { kind: 'new', text: 'He can point at things. Asked to show a task, a memory, an idea, a saved topic or a job application, he opens its screen, scrolls to it and lights it up for a few seconds. When he has just saved an idea or prepared an application for you, he may take you to it himself.' },
      { kind: 'new', text: 'He does not move the screen under you. If showing something was his own idea and you have touched the page since you asked, you get a notice with a Show button instead.' },
      { kind: 'new', text: 'He can switch his own sound: "go quiet" and "speak again" mute and unmute him, "stop listening" ends a spoken conversation, "start listening" begins one, and the wake word can be switched on or off by asking. After "stop listening" he tells you how to get him back: the microphone button, or the wake word if it is on.' },
      { kind: 'improved', text: 'The day\'s cards stay up when you asked to see them, instead of closing again after a few seconds.' },
      { kind: 'fixed', text: 'A long idea was cut off at 600 characters without anyone being told, which is how the guitar practice idea lost its second half. An idea may now run to 1,500 characters, and one that is still too long is sent back to be said more briefly rather than cut.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'A record of every change, and a wake word',
    changes: [
      { kind: 'new', text: 'An Activity screen in the Menu lists every change: to tasks, reminders, medications, memories, topics, money, job applications and settings, with when it happened and whether Corvo made it, you made it on a card, it came from Telegram, or the job search or the nightly review made it. Most changes have an Undo there.' },
      { kind: 'new', text: 'A small notice appears in the corner when something changes out of sight: a Telegram message that changed something, jobs the morning search found, a statement imported, money recorded, a memory saved or forgotten. There is one notice per reply, with Undo where the change can be taken back, and pressing it opens the Activity screen. A change you can see happen on a card raises none.' },
      { kind: 'new', text: 'A wake word. Switch it on in the Voice screen, and while this page is open saying "Hey Jarvis" unmutes Corvo, closes whatever screen is open and starts listening, with no click. The listening for the phrase happens in your browser, so nothing is sent anywhere until it is heard. It works on a computer. The phrase is "Hey Jarvis" until a model for "Hey Corvo" has been trained; the README says how.' },
      { kind: 'fixed', text: 'On a phone the whole page could slide a little to one side when a card was brought into view, pushing the screens in the Menu off the left edge.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Talking that feels like talking',
    changes: [
      { kind: 'new', text: 'You can speak over Corvo. In a hands-free conversation the microphone stays open while he answers, and the moment your voice is heard he stops, the rest of his reply is dropped, and what you say becomes your next message. This works on a computer, with the server voice or with the voice muted, and is best with headphones.' },
      { kind: 'new', text: 'Hold to talk: he listens only while you hold the microphone button (or Space with the button in focus) and your message goes when you let go, so a pause never sends it early.' },
      { kind: 'new', text: 'A Voice screen in the Menu: hands free or hold to talk, how long a pause ends your message, whether speaking stops him, and a slider that holds the subtitles back to match Bluetooth headphones.' },
      { kind: 'improved', text: 'He waits longer before deciding you have finished: nearly two seconds of quiet by default, longer still after a word such as "and" or "because". Your words show in the message box as you say them, and pressing the microphone again sends at once.' },
      { kind: 'improved', text: 'The voice and the words stay together. The next sentence is fetched while the current one plays, so the gaps between sentences are gone, and each phrase appears when its sound starts.' },
      { kind: 'fixed', text: 'The first words of a reply were lost on Bluetooth headphones, which go to sleep between sounds. A silent sound now keeps them awake during a conversation, and the first word waits half a second for them.' },
      { kind: 'fixed', text: 'A sentence could be cut off by the next one starting. Sentences now play one after another from a queue, and only a new message, the mute button or your own voice stops one.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Files on the screen, a tidier toolbar and a Usage screen',
    changes: [
      { kind: 'new', text: 'Files can be attached on the screen: the paperclip in the message box, dropping a file anywhere on the page, or pasting one. A bank statement is imported and anything else is read, as on Telegram.' },
      { kind: 'new', text: 'A Usage screen shows what the model has cost today, over the last week and over the last month, by day and by what it was doing.' },
      { kind: 'new', text: 'Removing a task, reminder or medication offers an Undo for a few seconds.' },
      { kind: 'new', text: 'While something slow is under way, such as writing a résumé or reading a file, a line above the message box says what.' },
      { kind: 'improved', text: 'The toolbar is down to Today, Discuss and a Menu holding History, Memory, Jobs, Ideas, Usage and What\'s new. The Menu button carries the count of anything new.' },
      { kind: 'improved', text: 'The message box grows to several lines, so a pasted job posting can be looked over before it is sent. Enter sends; Shift and Enter starts a new line.' },
      { kind: 'improved', text: 'In discussion mode the message box is edged in blue and its prompt changes, so the mode is visible where you type.' },
      { kind: 'improved', text: 'On the cards the date of a reminder sits under its text instead of squeezing it, and the repeat, star and remove buttons are larger and easier to see.' },
      { kind: 'fixed', text: 'The cards no longer show faintly through an open History, Memory, Jobs or Ideas screen.' },
      { kind: 'fixed', text: 'The Copy buttons on the Ideas and Jobs screens did nothing when the page was opened from another device over plain HTTP. They copy there now, and say so if the browser refuses.' },
      { kind: 'fixed', text: 'The development server now answers when reached through Tailscale (a ts.net name) instead of refusing the host. Other names can be listed in ALLOWED_HOSTS.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Easier on a phone, and replies that stay',
    changes: [
      { kind: 'new', text: 'What you said and the whole reply now stay above the message box until your next message, so a long answer can be reread without opening History. The × clears them.' },
      { kind: 'improved', text: 'What you said shows as soon as it is sent, which makes a misheard voice message obvious at once.' },
      { kind: 'improved', text: 'With the voice switched off, the reply appears as it is written instead of a phrase at a time.' },
      { kind: 'improved', text: 'On a phone the buttons sit along the top instead of across the face, the character is drawn larger, and the cards are a row to swipe through.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Costing less to run',
    changes: [
      { kind: 'new', text: 'Every request to the model is logged with what it cost. Running npm run usage on the server prints the last two weeks by day and purpose.' },
      { kind: 'improved', text: 'A conversation left alone for an hour starts fresh, picking up from a recap, instead of paying again for everything said before.' },
      { kind: 'improved', text: 'The instructions and the conversation stay in the model\'s cache for an hour rather than five minutes, so a reply after a pause is cheap.' },
      { kind: 'improved', text: 'Résumés and notes are written in a request of their own, so they are no longer carried along and paid for with every later message. Long files are read a stretch at a time for the same reason, and searched for what you asked about.' },
      { kind: 'improved', text: 'Tasks, calendar, weather and the rest are sent to the model only when they have changed, not with every message.' },
      { kind: 'improved', text: 'Everyday conversation runs on a cheaper model; discussion mode, résumé writing, the nightly review and the job search keep the stronger one. Both can be set in .env.' },
      { kind: 'improved', text: 'The morning job search reads fewer pages and can skip weekends. The nightly review is sent as a half-price batch.' },
      { kind: 'fixed', text: 'After a failed reply, the assistant could lose sight of its memory for the rest of the conversation.' },
      { kind: 'fixed', text: 'Running out of API credit is now said in plain words instead of a general error.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'A job search every morning',
    changes: [
      { kind: 'new', text: 'Tell the assistant what jobs you are looking for and it searches the web every morning, reads the postings, weighs them against your résumé and sends you the best few on Telegram, each with why it fits and what is missing.' },
      { kind: 'new', text: 'Say "prepare the second one" and it tailors your résumé and writes the note for that job. Say one is not for you and it is dropped. A job already shown does not come back.' },
      { kind: 'new', text: 'The Jobs screen shows what was found and the search settings: what to look for, the hour, on or off, and a button to search now.' },
      { kind: 'improved', text: 'Preparing an application now always gets the more careful level of thought, also when you ask for it in a few words.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Ideas and release notes',
    changes: [
      { kind: 'new', text: 'An Ideas screen for the abilities the assistant thinks are worth building next. Copy one to hand to your coding assistant, add your own, and remove one when it is built or not wanted.' },
      { kind: 'new', text: "A What's new screen with these release notes, marked when there is something you have not seen yet." },
      { kind: 'improved', text: 'The assistant is told what was recently built, so it can say what is new and clears an idea from its list once it has been built.' },
      { kind: 'improved', text: 'Ideas moved off the Memory screen, which now holds only what it remembers about you.' },
    ],
  },
  {
    date: '2026-12-13',
    title: 'Files on Telegram, and job applications',
    changes: [
      { kind: 'new', text: 'Any PDF, Word (.docx) or text file sent on Telegram is read and answered like a message. Bank statements are still imported.' },
      { kind: 'new', text: 'Job applications: your résumé is kept on file, and from a job posting the assistant writes a tailored résumé (as a Word file) and a short note, and logs the application on a Jobs screen.' },
      { kind: 'new', text: 'Saying an application was sent adds a reminder to follow up a week later.' },
      { kind: 'fixed', text: 'A résumé sent as a PDF was rejected for not being a bank statement.' },
      { kind: 'fixed', text: 'A long message that Telegram splits in two was answered as two separate messages.' },
    ],
  },
  {
    date: '2026-12-12',
    title: 'Memory, a nightly review and sign-in',
    changes: [
      { kind: 'new', text: 'Long-term memory: goals, commitments, routines, people and preferences are saved as you talk and shown on a Memory screen, where anything can be deleted.' },
      { kind: 'new', text: "Every night the day's conversations are reviewed and the memory tidied, with a short journal entry for the day." },
      { kind: 'new', text: 'The assistant notes abilities it lacks that would be worth building.' },
      { kind: 'new', text: 'A password sign-in in front of everything, and a service file to keep it running.' },
    ],
  },
  {
    date: '2026-12-12',
    title: 'Speaking speed',
    changes: [{ kind: 'new', text: 'A VOICE_SPEED setting for how fast the assistant talks.' }],
  },
  {
    date: '2026-12-12',
    title: 'First version',
    changes: [
      { kind: 'new', text: 'A full-screen character to talk to, by voice or typing, with subtitles timed to the voice.' },
      { kind: 'new', text: 'The Today board: date and weather, calendar, medication, tasks and reminders, with a spoken morning briefing.' },
      { kind: 'new', text: 'Telegram, including voice notes, feeding the same lists as the screen.' },
      { kind: 'new', text: 'Finances: reads the expense tracker, records spending you mention and imports bank statements.' },
      { kind: 'new', text: 'Discussion mode with web search and topics saved to dig into later, and a searchable History of every conversation.' },
    ],
  },
];

const KIND_WORDS: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' };

/** The latest release notes as text for the language model. */
export function describeReleases(count = 3): string {
  const latest = RELEASES.slice(0, count).map(
    (release) => `${release.date}, ${release.title}:\n${release.changes.map((change) => `- ${KIND_WORDS[change.kind]}: ${change.text}`).join('\n')}`,
  );
  /* The rest by title alone: enough to know that something exists, at a line each. */
  const earlier = RELEASES.slice(count).map((release) => `- ${release.date}: ${release.title}`);
  return (
    `What was most recently built or fixed in you, newest first:\n\n${latest.join('\n\n')}` +
    (earlier.length > 0 ? `\n\nEverything built or fixed in you before that, by title, newest first:\n${earlier.join('\n')}` : '')
  );
}
