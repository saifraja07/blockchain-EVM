# Screenshot checklist

Save images in `docs/screenshots/` using the file names below. Use one fresh election for all of them (three candidates, five codes, two votes) so the numbers match across pictures.

**Capture settings:** browser window about 1280 px wide for desktop shots and 390 px wide for the one phone shot; zoom 100%; hide bookmarks bars and personal tabs; keep the address bar visible on the live-URL shot.

| # | File name | Page and state | What the picture must show |
|---|---|---|---|
| 1 | `01-home.png` | Home with the demo election listed | Title, Open badge, vote count |
| 2 | `02-admin-login.png` | `/admin` signed out | Login form |
| 3 | `03-admin-create.png` | Create form filled in | Title, three candidates, five voter codes |
| 4 | `04-voter-codes.png` | Codes panel after creating | The "Shown once" warning and the codes (blur or use throwaway codes before sharing publicly) |
| 5 | `05-vote-form.png` | Election page, form filled in | Code entered, a candidate selected |
| 6 | `06-receipt.png` | Receipt after voting | Block number and hash |
| 7 | `07-duplicate-rejected.png` | Same code submitted again | The red rejection message |
| 8 | `08-results-live.png` | Election page results | Per-candidate counts, "Chain verified" line, latest block hash |
| 9 | `09-ledger-explorer.png` | Explorer with one block open | Index, type, timestamp, nullifier, previous hash, nonce, hash |
| 10 | `10-verify-valid.png` | After pressing Verify chain | Green "Chain is valid" with block count |
| 11 | `11-admin-tamper.png` | Admin list after the tamper toggle | The "Tampered" badge and the Restore button |
| 12 | `12-verify-broken.png` | Verify after tampering | Red "Chain is invalid", the broken block highlighted, later block marked not counted |
| 13 | `13-verify-restored.png` | After restoring and verifying | Green "Chain is valid" again |
| 14 | `14-closed-final.png` | After closing | "Final results", the CLOSE block at the top of the explorer, "Voting has ended" |
| 15 | `15-mobile-election.png` | Election page at 390 px wide | Layout stacks cleanly, nothing cut off |
| 16 | `16-live-url.png` | Same flow on the Vercel URL | The `vercel.app` address in the browser bar |

## Presentation slides (suggested order)

1. Problem and goal (README sections 1 and 2)
2. Architecture diagram (README section 5)
3. Block fields and the hash link (README section 6, picture 9)
4. Voting flow with the one-time code (pictures 5 to 7)
5. Tamper demo (pictures 10 to 13)
6. Limitations, said plainly (README sections 3, 8 and 18)
7. Future work (README section 19)
