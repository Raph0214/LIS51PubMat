# GAME DESIGN

## GAME OVERVIEW

A 3D investigation puzzle where the player explores an environment, searches for clues, and identifies a person's LIS track.

The player cannot move around but can look around the environment and interact with objects.

Each investigation contains a randomized set of clues, some of which overlap between tracks or provide context for other clues.

The objective is to examine the evidence and determine which of the six LIS tracks the person belongs to.

## TRACKS

The game features six LIS tracks, each representing a different area of information work.

1. **Librarianship**
2. **Archiving**
3. **Information Technology**
4. **Health Information**
5. **Legal Information**
6. **Finance**

## CORE GAMEPLAY

1. Players search the environment and inspect objects to discover clues.
2. Each investigation contains three track clues, one distractor clue, and one context clue.
3. The journal displays the five possible clue objects and six LIS tracks from the beginning.
4. Players manually confirm or eliminate evidence in the journal to narrow down possible tracks.
5. Players can submit their answer at any point. Either a correct or incorrect answer ends the investigation.
6. Each new investigation randomly selects a target track and changes the locations of the clue objects.

### Main menu and narrative

The game loads the office before revealing the wider menu view. Play opens the introduction and About opens the About screen. Journal access and object interaction begin after Begin Investigation or Skip.

The game opens with dialogue over the office. Next advances one message at a time. The journal and object interaction become available after Begin Investigation.

The introduction displays these messages in order.

1. When people hear Library and Information Science, they usually think of libraries and librarians.
2. But LIS goes beyond that. Information is everywhere, and it needs to be organized, managed, preserved, and made accessible in many different settings.
3. From libraries and archives to hospitals, law offices, financial institutions, and the technology sector, LIS has many different fields.
4. LIS has many different fields and areas of application. This activity focuses on six tracks, each dealing with information in a different context.
5. Privacy notice: We collect anonymous gameplay events and technical errors for testing and send them to a private Discord server. We do not collect personal information.

A separate screen lists Librarianship, Archiving, Information Technology, Health Information, Legal Information, and Finance. Continue opens the instructions.

1. Around this office, you'll find several objects. Each one can give you a clue about a particular LIS track.
2. Look around by dragging your mouse or finger. Click or tap an object to inspect it.
3. Use your journal to review the clues. You can confirm or eliminate evidence to narrow down the possible tracks.
4. Once you've made your decision, select a track and submit your answer.
5. Take your time. You can submit your answer whenever you're ready.

Begin Investigation opens the office for play. A correct answer displays the conclusion.

1. Correct! You've identified the LIS track associated with the evidence.
2. As you've seen, information work takes place in many different settings. It isn't limited to libraries or traditional librarianship.
3. These six tracks are just some of the different paths within Library and Information Science. There's more to LIS than you might have initially thought.

Dialogue appears centered over a blurred office view. Skip during the introduction or instructions starts a fresh investigation. Finish or Skip during the conclusion opens About. About describes the activity and lists Phasmophobia, Raphael Lorenzo Celis for 3D modeling and programming and development, assistance from OpenAI Codex, and a link to the GitHub repository.

Credits list Phasmophobia as gameplay inspiration, Raphael Lorenzo Celis for 3D modeling and programming and development, and assistance from OpenAI Codex.

### Looking and inspecting

Dragging with the mouse or a finger controls the view from a fixed position. Horizontal rotation is limited so the edge of the view reaches approximately halfway across the door without revealing the back wall.

The cursor targets props for highlighting. Clicking, tapping, or pressing E inspects the targeted prop and displays its label and any associated message below the label. Inspection starts in the template orientation and uses the office environment lighting. Close or press Escape to return to the office. Opening and then closing the journal during inspection also exits inspection.

The gameplay camera and drag state reset before the introduction when Play is pressed, and again when an investigation restarts. The desktop prompt appears when the pointer is stationary in the office or inspection view and hides while it moves. Inspection supports dragging to rotate and scrolling to zoom; touch supports dragging and pinching.

During an investigation, a subtle edge vignette frames the office. The objective below the upper-left pause button reads: “Examine the objects around the office, gather clues, and determine which LIS track they point to.” It stays in the same position and size during journal use and inspection.

### Journal interface

Press J or tap the notebook at the bottom of the screen to toggle the journal. Escape and Close also close it. The office remains visible and the investigation continues while the journal is open.

The matte black notebook opens to an Evidence page on the left and a Tracks page on the right. Both pages remain visible on smaller screens and can scroll independently.

Players use the checkmark to confirm a clue or the X to eliminate it. Selecting the active control again returns the clue to Unmarked. Confirmed means the clue is relevant to the target track and is shown in muted green. Eliminated means the player believes it is the distractor and is shown in muted red. Possible tracks supported by confirmed evidence use a green check; eliminated tracks use red. Inspection leaves statuses unchanged. Closing the journal preserves decisions. A new investigation resets all five clues to Unmarked.

Tracks show Possible or Eliminated using the clue matrix. Confirmed clues eliminate tracks without the clue. Eliminated clues eliminate tracks with the clue. Unmarked clues have no effect. Results update whenever evidence changes and reset to Possible for a new investigation. Select a possible track again to deselect it; eliminating a selected track also clears the selection. Eliminated tracks cannot be selected.

Only possible tracks can be selected. A selection is cleared if a later evidence decision eliminates it. Players can revise evidence before submission. Submit Answer requires a selection and is unavailable when all tracks are eliminated.

Submission compares the selected track with the investigation target. A correct answer opens the conclusion and About. An incorrect answer opens a centered failure dialogue without revealing the target. Players can return to the main menu or start a new investigation, which resets the journal and generates fresh clues.

### Pause and controls

Escape or the upper-left menu button opens the pause menu during an investigation. The menu button also closes inspection to pause; Escape closes inspection first. Resume or Escape returns to play. Restart Investigation and Return to Main Menu ask for confirmation. Restart generates fresh clues and resets the journal and camera. Returning to the menu opens the title view.

On desktop the custom cursor shows the relevant instruction below the stationary pointer in the office or inspection view. Moving the pointer hides the instruction. Hovering does not display a prop label. Opening the journal during inspection closes the inspection immediately; the notebook remains nonmodal and the office is blurred behind it. Touch uses the existing drag and tap controls without keyboard hints.

## CLUE SYSTEM

The game uses a shared pool of five physical objects as potential track clues. Each object is associated with multiple LIS tracks. Players must examine the combination of evidence to identify the target's track.

### Clue Objects

1. Ledger
2. Audit Trail
3. Statistical Report
4. Membership Agreement
5. Preservation Sleeve

### Clue Matrix

| Clue Object          | Librarianship | Archiving | IT  | Health | Legal | Finance |
| -------------------- | :-----------: | :-------: | :-: | :----: | :---: | :-----: |
| Ledger               |       ✓       |     ✓     |     |   ✓    |       |    ✓    |
| Audit Trail          |               |     ✓     |  ✓  |        |   ✓   |    ✓    |
| Statistical Report   |       ✓       |           |  ✓  |        |       |    ✓    |
| Membership Agreement |       ✓       |           |  ✓  |   ✓    |   ✓   |         |
| Preservation Sleeve  |               |     ✓     |     |   ✓    |   ✓   |         |

Each track has a unique combination of three clues.

### Clue Types

- **Track clues (3):** Objects associated with the target's LIS track.
- **Distractor clue (1):** An object not associated with the target's track.
- **Context clue (1):** A message explaining why the distractor object is present despite being unrelated to the target.

### Context Clue Objects

Context clues can appear through three types of objects:

1. Phone Message
2. Pocket Notebook
3. Desk Calendar

Each context clue object has a corresponding message for each of the five possible clue objects.

### Context Clue Messages

**1. Ledger**

- **Phone Message:** "I think I left my ledger on your desk. Could you keep it there until I get back?"
- **Pocket Notebook:** "Daniel's ledger is still at the office. Remind him to get it."
- **Desk Calendar:** "Meet with Daniel. He'll get his ledger."

**2. Audit Trail**

- **Phone Message:** "I left the audit trail documents at your office. I might need them again for the project, so please keep them safe."
- **Pocket Notebook:** "Return the audit trail records to the project team."
- **Desk Calendar:** "Follow up with James about his audit trail records."

**3. Statistical Report**

- **Phone Message:** "Hey, I left the statistical report at your office after our meeting. I'll pick it up tomorrow."
- **Pocket Notebook:** "Return Ana's statistical report when she visits."
- **Desk Calendar:** "Meeting with Mark. Remind him to bring his statistical report."

**4. Membership Agreement**

- **Phone Message:** "I forgot to take my membership agreement when I left. Can you keep it for me?"
- **Pocket Notebook:** "Lisa still needs to get her membership agreement from the office."
- **Desk Calendar:** "Remind Lisa to get her membership agreement."

**5. Preservation Sleeve**

- **Phone Message:** "I left my preservation sleeve at your office. I'll get it when I visit again."
- **Pocket Notebook:** "Sarah left her preservation sleeve at the office. Remind her to get it next time."
- **Desk Calendar:** "Remind Sarah to get her preservation sleeve."

### Unrelated Objects and Special Objects

- **Unrelated objects:** Environmental objects with no investigative significance.
- **Special objects:** Versions of the three context clue objects without context clue messages.

Special objects are added to the random unrelated object pool. They are not guaranteed to appear in every investigation.

The three possible special object types are:

1. Phone Message
2. Pocket Notebook
3. Desk Calendar

## ENDING MESSAGE

The conclusion after a correct answer communicates the game's central message.

**LIS is more than the traditional idea of librarianship.**

The six tracks represented in the game demonstrate the different fields and areas of work within Library and Information Science. The objects used as evidence symbolize how information work exists in different contexts, not just in libraries.

The ending should leave players with a broader understanding of the different fields within LIS.

## Properties

| Property   | Type                      | Description                                                               |
| ---------- | ------------------------- | ------------------------------------------------------------------------- |
| `label`    | String                    | Name displayed when the player interacts with the prop.                   |
| `type`     | String                    | Determines the prop's category: `environment`, `track`, or `context`.     |
| `amount`   | Integer                   | Maximum number of instances to spawn.                                     |
| `locators` | String or list of strings | Names of the locator collections where the prop can spawn.                |
| `tracks`   | String or list of strings | LIS tracks associated with a track prop.                                  |
| `variant`  | String                    | Identifies the context prop variant.                                      |
| `parent`   | String                    | Name of the parent context prop whose shared properties the variant uses. |

### Prop Types

- **environment:** Ordinary environmental props with no investigative significance.
- **track:** Clue objects associated with one or more LIS tracks.
- **context:** Context clue objects that may contain a message explaining why a distractor is present.

### Context Variants

Context props have a base variant and variants corresponding to each track clue object:

- `base`
- `Ledger`
- `Audit Trail`
- `Statistical Report`
- `Membership Agreement`
- `Preservation Sleeve`

The base variant contains no context clue message. The other variants contain a message corresponding to the named clue object.

Each context prop has shared properties: `label`, `type`, `amount`, and `locators`. These are defined on the parent context prop rather than repeated on every variant object.

Each variant object has two properties:

- `variant`: Identifies the variant.
- `parent`: Identifies the parent context prop from which it inherits its shared properties.

## SPAWNING RULES

Spawning uses locator objects to determine where props can appear. Once a locator is selected, it is removed from the available locator pool so it cannot be selected again.

### Investigation Setup

1. Randomly select the target LIS track.
2. Spawn the three track clue objects associated with the selected track.
   - Select an available locator for each object.
   - Remove each selected locator from its pool.
3. Select one of the two remaining clue objects as the distractor.
4. Spawn the distractor at an available track clue locator.
   - Remove the selected locator from its pool.
5. Select a context prop variant corresponding to the distractor.
6. Spawn that context prop with its message at an available locator.
   - Remove the selected locator from its pool.
7. For each of the other two context props, independently give its base variant a 50% chance to spawn.
   - If selected, spawn the base variant at an available locator.
   - Remove the selected locator from its pool.

### Environment Spawning

1. Spawn environment props using their `amount` and `locators` properties.
2. Select an available locator for each instance.
3. Remove each selected locator from its pool.
4. Repeat until the requested amount is reached or no available locators remain.

### Spawning Rules

- A locator can only be used once during an investigation.
- If there are fewer available locators than the requested amount, spawn only as many instances as there are available locators.
- Props may use multiple locator collections.
- The selected locator must be removed from every applicable pool to prevent it from being used again.
- Only one context prop with a message is guaranteed to spawn per investigation.
- The other two context props use their base variants and may or may not appear as unrelated objects.
- Unrelated objects have no investigative significance.
