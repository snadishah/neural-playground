# How to run Neural Playground

This guide assumes you have never run a program like this. Follow it from top to bottom.

**What it is:** a page that opens in your browser and shows a small neural network learning to tell blue circles from orange triangles. It runs on your own computer. Nothing you do in it is sent anywhere.

## First time only

You need the internet for this part.

### 1. Install Node

Node is the free program that runs this project.

1. Go to <https://nodejs.org/en/download> and get **version 26**.
2. Open the file you downloaded and follow its steps.

### 2. Open a terminal

- **Mac:** press Command and Space, type `Terminal`, press Enter.
- **Windows:** press the Windows key, type `Command Prompt`, press Enter.

Type this and press Enter:

```bash
node --version
```

It should print a number that starts with `v26`. If it does not, close the terminal, open a new one and try again.

### 3. Get the project

If you already have the `neural-playground` folder, skip to step 4.

1. Open <https://github.com/snadishah/neural-playground>.
2. Press the green **Code** button, then **Download ZIP**.
3. Unzip the file. The folder may be called `neural-playground-main`.

### 4. Go into the folder

In the terminal, type `cd` and a space. Drag the project folder from Finder or File Explorer into the terminal window, then press Enter.

### 5. Install what the project needs

```bash
npx pnpm@12.30.1 install --frozen-lockfile
```

If it asks whether to install pnpm, type `y` and press Enter. Wait for the word **Done**.

## Every time you want to use it

1. Open a terminal and go into the folder, as in step 4.
2. Run this:

```bash
npx pnpm@12.30.1 dev
```

3. It prints an address, usually <http://localhost:5173>. Open that address in your browser.
4. **Keep the terminal window open.** The page stops working when you close it.

To stop, click the terminal and press Control and C together.

## What to do once it is open

Begin with **Start here**. It explains the idea in seven short parts and lets you try the main buttons. Then try this:

1. Open **Train** and press the big **Train** button. The colors on the map move as the network learns.
2. Press **Pause** when the border between the colors stops moving much.
3. Press any dot on the map, then **See why**, to go through how the network judged that dot.

### The tabs

| Tab | What it is for |
| --- | --- |
| Start here | The short introduction, from zero |
| Train | Let the network practise and watch its map change |
| Look inside | See the network itself, and what each neuron has learned |
| Follow a dot | See, step by step, how the network judged one dot |
| Change it | Try other dots, a bigger network or bigger corrections |
| Experiments | Guess what will happen, then test your guess |
| Compare | Put two runs side by side, and open your saved ones |

### The main buttons

| Button | What it does |
| --- | --- |
| Train / Pause | Lets the network practise until you pause it |
| One small step | Looks at a handful of dots and makes a single correction |
| One full round | Goes through every practice dot once |
| Start over | Makes the network forget everything it has learned |

**Help**, at the top of the page, explains every button, tab and word again. It also lists the keyboard shortcuts.

## Saving your work

- Saved runs stay in the browser you used. Another browser, or a different address such as `localhost:5174`, will not show them.
- To keep a run or move it to another computer, open **Compare** and press **Save this run as a file**. **Open a run from a file** brings it back.
- To delete everything, open **Help** and press **Delete all my data**.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `command not found: node`, or `'node' is not recognized` | Install Node (step 1), then open a new terminal |
| `node --version` does not start with `v26` | Install version 26 (step 1), then open a new terminal |
| `Command "dev" not found` | The terminal is not in the project folder. Repeat step 4 |
| Another error when starting | Run the install command in step 5, then start again |
| The browser says it cannot connect | The terminal was closed or stopped. Run the start command again |
| The address ends in a number other than 5173 | That is fine, because 5173 was busy. Use the address it printed |
| Training has stopped and a red message appears | Press the button in the message to go back to a working state |

## For developers

Check everything (types, code rules, unit tests, build and browser tests). The first command is needed once:

```bash
npx pnpm@12.30.1 exec playwright install chromium firefox webkit
```

```bash
npx pnpm@12.30.1 verify
```

Build the finished version and open it at <http://localhost:4173>:

```bash
npx pnpm@12.30.1 build
```

```bash
npx pnpm@12.30.1 preview
```

`build` puts the finished site in `dist/`. Any host for static files can serve that folder.

The [README](README.md) covers how the project works, its measured results and its limits.
