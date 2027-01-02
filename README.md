# ToolBatcher

Pick command-line tools and apps once, then install them on Windows, macOS and Linux.

![The page: search and groups of tools on the left, the setup with its commands on the right](docs/page.webp)

- **37,000 tools and packages, and 23,000 apps.** They come from [conda-forge](https://conda-forge.org), [mise](https://mise.jdx.dev), [winget](https://github.com/microsoft/winget-pkgs), [Homebrew](https://github.com/Homebrew/homebrew-cask) and [Flathub](https://flathub.org), so there is no list to keep up by hand.
- **Always current.** A job rebuilds the list every 3 hours, with the newest versions and their release dates.
- **One link per setup.** Send it to a class or a team, and everybody gets the commands for their own system, on Intel, AMD and ARM chips.
- **Start from what you have.** Paste the list that winget, Homebrew, apt, dnf, pacman or Flatpak prints.
- **Easy to keep up and to undo.** mise can update the tools by itself once a day, and the page has the commands to update and to remove everything.
- **It remembers your setups.** The last 8 stay in your browser, and nobody else sees them.

There is no server, database or account. The page hands out plain commands for mise, an open-source installer, and has no script of its own:

```sh
mise settings set minimum_release_age 3d
mise settings set enable_backends core,aqua,conda
mise use -g node@26
mise use -g conda:git
mise bootstrap packages use -g --yes winget:Mozilla.Firefox
mise install --dry-run node@26 conda:git
mise bootstrap packages status
```

The last two install nothing. They say of each tool and app whether it is there.

Somebody who does not want mise can download an `environment.yml` for conda, mamba or pixi. It has the tools that conda-forge offers for their system, and names the ones it does not have.

## Safety

- **Only names and versions reach a command.** They have to be in the package list and may only contain characters that mean nothing to a shell. A link that somebody made to do harm cannot add anything else.
- **New releases wait 3 days**, because hijacked ones are usually found within days.
- **Only reviewed sources.** mise may use its built-in tools, the aqua registry and conda-forge. npm, PyPI and others, where anybody can publish an install script, are switched off.
- **Apps are different, and the page says so.** They come straight from winget, Homebrew’s list or Flathub, always in their newest version. The 3 days and the vulnerability check do not hold for them.
- **Known vulnerabilities are shown**: those of a tool and those of every package it brings along. They come from [OSV](https://osv.dev) and from npm's own list. What conda-forge has repaired in a package itself does not count.
- **"Not checked" does not mean safe.** It means that neither list has anything about that project. Libraries that were built into a program can't be seen either.
- **The page can only load its own files.** It has no trackers and asks no other site for anything.

Nobody can promise that a package has no vulnerabilities. The page shows what is known before you copy a command.

## Run it

You need Node 22.15 or newer.

```sh
npm ci
npm run packages   # builds the package list, takes 5 to 10 minutes
npm run dev
```

On Windows, [install mise](https://mise.jdx.dev/installing-mise.html) before `npm run packages`. On macOS and Linux it comes along by itself.

## Put it online

GitHub makes the page, and Vercel hands it out at [toolbatcher.vercel.app](https://toolbatcher.vercel.app). There is no password or key between the two that somebody could steal: GitHub vouches for its own job, and Vercel lets that job in once you allow it.

1. [Add a policy for GitHub on Vercel](https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fsettings%2Fbuild-and-deployment%3FaddOidcPolicy%3Dvercel-cli&title=Add+a+Vercel+CLI+OIDC+Policy): GitHub Actions, this repository, the branch `main`, the project `toolbatcher` and the command `deploy`. The same form is in the settings of the team under Build and Deployment, OIDC Policies, **Add** next to Vercel CLI Policies.
2. Merge or push to `main`. The page is new about a quarter of an hour later. From then on it is made anew every 3 hours.

If something is on `main` already, open Actions, then Publish, and press **Run workflow** in place of step 2.

If a run fails, the last good page stays online, and it says so once its list is more than a day old.

In a public repository GitHub switches scheduled jobs off after 60 days without activity. Dependabot suggests updates every week, and merging one of them is activity. Should the job be off all the same, open Actions, then Publish, and press **Enable workflow**.

For a page of your own, make a project on Vercel and put its numbers and its address at the top of `.github/workflows/publish.yml`.

## Change the tools

The groups on the start page are in `data/tools.json` and the kits in `data/kits.json`. A tool needs a name in mise (`node`) or conda-forge (`conda:git`), and an app its names in winget, Homebrew and Flathub:

```json
{ "id": "conda:git", "name": "Git", "command": "git", "group": "git", "about": "Version control", "words": ["scm"], "from": ["Git.Git"] }
{ "id": "winget:VideoLAN.VLC", "cask": "vlc", "flatpak": "org.videolan.VLC", "name": "VLC", "group": "apps", "about": "Plays any video or sound", "words": ["media"] }
```

`command` is what the daily check starts after installing it. `from` holds the names that other package managers use, for imported lists.

Some tools need more on one system:

| Field | What it says |
|---|---|
| `"winget": "nim.nim"` | conda-forge has no build for Windows, so it comes from winget there. `"PHP.PHP.*"` stands for a package for each line of versions |
| `"skip": {"macos": "path"}` | conda-forge's build is of no use there: its command is not found (`path`), it does not start (`broken`), or the system has the tool already (`there`). mise's own or winget's takes its place, if there is one |
| `"needs": {"windows": ["erlang"]}` | It does not work there without these, so the page puts them in front of it, in this order |
| `"note": {"windows": "…"}` | What people there should know before they paste |

The last entry, Microsoft's C++ runtime, belongs to no group, so it is not on the start page. A few programs do not start on Windows without it. Of the thousands that nobody has tried, some may need it too: Windows then says that `VCRUNTIME140.dll` is missing. Whoever searches the page for that name finds it.

## Tests

| Workflow | When | What it does |
|---|---|---|
| Test | every push | Runs `npm run lint`, `npm test` and `npm run test:browser`, which tries the page in Chromium, in Firefox and in WebKit, the engine of Safari |
| Install check | every day, and when tools or commands change | Pastes the commands into new terminals on Windows, macOS and Linux, with a few apps among them, and compares what the last lines say with what is really there. On Windows also for two people who are no administrators, one of them with a space and an accent in the name. Then installs and starts every tool on the start page, without the help of what is only on GitHub's machines. Also asks mise whether the page is right about what comes along with them, and lets a conda client solve the `environment.yml` of every kit. Downloads break off now and then, so whatever did not arrive gets a second try |
| Publish | every 3 hours | Builds the package list and puts the page online |

To run the browser tests on your computer, first run `npx playwright install`.

Now and then one of GitHub's Intel Macs stops answering in the middle of the install check. That job ends without a log and says nothing about the tools, so just run it again.

## Where things are

| Folder | What is in it |
|---|---|
| `data` | The tools and kits on the start page, written by hand |
| `jobs` | The package list job and the install checks |
| `src/core` | Commands, links, search and import, without any page code |
| `src/components` | The page |
| `src/styles.css` | Its colours, type and layout. Yellow always means "in your setup" |
| `tests` | Tests for all of it |
