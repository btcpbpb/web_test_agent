# GitHub Search Playwright Agent

Base URL: https://github.com

- goto /search?q=playwright-agent&type=repositories&s=stars&o=desc
- expect visible Repositories
- wait for link [data-testid="results-list"] h3 a[href^="/"]
- open first link [data-testid="results-list"] h3 a[href^="/"]
- expect visible playwright-agent
