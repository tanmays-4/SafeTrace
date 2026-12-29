# What you need to do yourself

Everything else is built, tested and measured. Only these steps are left, because they need your accounts.

1. **Check that everything passes on your machine.** (It uses the Node copy in `.tools/node`; on a fresh clone `verify.sh` downloads one there automatically.)

   ```bash
   ./verify.sh
   ```

2. **Create the first commit.** `.gitignore` already keeps out `node_modules/`, `.tools/`, `real_hars/`, `planted_hars/`, `.bench-data/`, `dist/`, `.pgdata/` and key files.

   ```bash
   git init && git add -A && git commit -m "SafeTrace: clean HAR files locally and keep the diagnosis"
   ```

3. **Create the GitHub repository and push it** (with the GitHub CLI, which is installed on this machine):

   ```bash
   gh repo create safetrace --public --source=. --remote=origin --push
   ```

   Without the GitHub CLI: create an empty repository named `safetrace` on github.com, then run this, putting your GitHub user name in place of YOUR_GITHUB_USER:

   ```bash
   git branch -M main && git remote add origin https://github.com/YOUR_GITHUB_USER/safetrace.git && git push -u origin main
   ```

Optional: to host the web app on GitHub Pages, open the repository on github.com, go to Settings > Pages and set Source to "GitHub Actions" (the workflow is in `.github/workflows/pages.yml`).

Optional: re-record the real sites and refresh every number (needs internet, about 3 minutes):

```bash
rm -rf real_hars && ./run_benchmark.sh
```

Nothing else is left for you to do.
