# Do's and don'ts

What I'd tell a friend before they build one.

## Before you start

**Do**
- [ ] Look in your drawers first. Any tablet with a current browser is worth a try.
- [ ] Open `public/index.html` and live with the made-up week for a minute. If the look isn't for you, you've lost nothing.
- [ ] Decide what you want to see from across the room. Mine is the time, what I'm doing now and how long is left.
- [ ] Try it on a stand or with removable strips before you drill into a wall.

**Don't**
- [ ] Don't buy hardware until the page has earned its place on what you already own.
- [ ] Don't put every feature on the screen. The versions I liked least were the ones showing the most.

## Setting it up

**Do**
- [ ] Set `OWNER_EMAIL` before you share the address with anyone.
- [ ] Set a monthly spend limit in the Claude Console.
- [ ] Publish the Google app. In Testing, you have to sign in again every seven days.
- [ ] Turn Auto-Lock off on the tablet and keep it plugged in.
- [ ] Test on the real tablet early. A page that works on a laptop can still fail on an iPad.

**Don't**
- [ ] Don't put keys in the code, in `config.js`, in a screenshot or in a chat. They go in with `wrangler secret put`.
- [ ] Don't use a short or made-up `SESSION_KEY`. Use the command in the guide.
- [ ] Don't commit `.dev.vars`.
- [ ] Don't take away the sign-in to "make it simpler". Without it, anyone with the address can read and change your calendar.

## Living with it

**Do**
- [ ] Say changes as they happen. "I'm done early" takes two seconds and keeps the hours honest.
- [ ] Give work events plain titles, such as "Acme meeting". The screen is visible to whoever is in the room, and titles are sent to Claude when you ask it for something.
- [ ] Tell people you live with that there's a microphone, and show them the button that turns it off.
- [ ] Check your employer's rules before you connect a work calendar.

**Don't**
- [ ] Don't use it for anything where a missed event would do harm, such as medication.
- [ ] Don't expect it to change meetings with other people. It leaves those alone on purpose.
- [ ] Don't point it at a shared family calendar. It's built for one person.

## Things an iPad won't let a web page do

I tried these so you don't have to:
- Hide the strip with the time and battery. Only a kiosk app can.
- Remember the microphone permission after you close the page. Leave it open.
- Use Safari's built-in speech recognition from the Home Screen. It stopped every time on mine, so this app records the sound and turns it into text on the server.
- Reliably keep the screen awake. That's what Auto-Lock is for.
