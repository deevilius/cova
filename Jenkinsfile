// COVA – build, unit tests and end-to-end tests of the comdirect projects.
// Multibranch pipeline on Bitbucket (Bitbucket Branch Source plugin), Linux agents without Docker.
// Required Jenkins setup: see docs/contributing/workstation-setup.md ("Jenkins").

//
// Security: build parameters are never interpolated into shell commands. They are validated against
// allowlists first ("Validate parameters") and handed to `sh` as environment variables in single-quoted scripts.

def listOf(String value) { (value ?: '').split(',')*.trim().findAll { it } }
def projectList() { listOf(params.PROJECTS) }
def stageList() { listOf(params.TEST_ENV) }
def browserList() { listOf(params.BROWSERS) }
def tagList() { listOf(params.TAGS) }
def domainList() { listOf(params.DOMAINS) }

def requireValid(String parameter, String value, boolean valid) {
  if (!valid) {
    error("Invalid value for ${parameter}: ${value}")
  }
}

def validateParameters() {
  if (!projectList() || !stageList()) {
    error('PROJECTS and TEST_ENV must not be empty')
  }
  for (project in projectList()) {
    requireValid('PROJECTS', project, (project ==~ /[a-z0-9][a-z0-9-]*/) && fileExists("projects/${project}/playwright.config.ts"))
  }
  for (stage in stageList()) {
    requireValid('TEST_ENV', stage, stage ==~ /(dev|feat|test)[0-9]{2}/)
  }
  for (browser in browserList()) {
    requireValid('BROWSERS', browser, browser in ['chromium', 'firefox', 'webkit', 'mobile-chrome', 'mobile-safari'])
  }
  for (tag in tagList()) {
    requireValid('TAGS', tag, tag ==~ /@?[A-Za-z0-9_-]+/)
  }
  for (domain in domainList()) {
    requireValid('DOMAINS', domain, domain ==~ /[a-z0-9]+(-[a-z0-9]+)*/)
  }
  if (env.CHANGE_TARGET) {
    requireValid('CHANGE_TARGET', env.CHANGE_TARGET, (env.CHANGE_TARGET ==~ /[A-Za-z0-9._\/-]+/) && !env.CHANGE_TARGET.contains('..'))
  }
}

// Playwright browser installations needed for the selected browsers (mobile devices use the desktop engines)
def browserInstallations() {
  def engines = [chromium: 'chromium', firefox: 'firefox', webkit: 'webkit', 'mobile-chrome': 'chromium', 'mobile-safari': 'webkit']
  def selected = browserList() ?: ['chromium', 'firefox', 'webkit']
  selected.collect { engines[it] }.unique().join(' ')
}

// --- Serenity/JS history per project × stage -------------------------------------------------------------------
// Every build archives the history of ALL projects and stages in the workspace (serenity-history.tar.gz), also
// those it did not run. The next build restores it from the newest build that has the archive, so a build with
// other PROJECTS/TEST_ENV, RUN_E2E=false or an aborted build never loses history. Branch builds without history
// of their own start from the history of main.

def copyHistoryFrom(String job, def selector) {
  copyArtifacts(projectName: job, selector: selector, optional: true, filter: 'serenity-history.tar.gz')
  return fileExists('serenity-history.tar.gz')
}

def restoreSerenityHistory() {
  def latest = (currentBuild.number as int) - 1
  for (int build = latest; build > 0 && build > latest - 20; build--) {
    if (copyHistoryFrom(env.JOB_NAME, specific("${build}"))) {
      echo "Serenity/JS history restored from build #${build}"
      return true
    }
  }
  if (env.BRANCH_NAME && env.BRANCH_NAME != 'main' && env.JOB_NAME.contains('/')) {
    def mainJob = env.JOB_NAME.replaceAll('/[^/]+$', '/main')
    for (selector in [lastCompleted(), lastWithArtifacts(), lastSuccessful()]) {
      if (copyHistoryFrom(mainJob, selector)) {
        echo "Serenity/JS history restored from ${mainJob}"
        return true
      }
    }
  }
  echo 'No Serenity/JS history found – starting a new one'
  return false
}

pipeline {
  agent { label "${params.AGENT_LABEL ?: 'linux'}" }

  parameters {
    string(name: 'PROJECTS', defaultValue: 'comdirect-web,comdirect-api,protrader', description: 'Test projects under projects/ (comma-separated)')
    string(name: 'TEST_ENV', defaultValue: 'test00', description: 'Environments (comma-separated): test00 (acceptance), test19 (release in production), or devxx, featxx, testxx of a team or developer, e.g. test21')
    string(name: 'BROWSERS', defaultValue: '', description: 'Browsers, e.g. chromium,firefox (empty: as configured per project)')
    string(name: 'TAGS', defaultValue: '', description: 'Only tests with these tags, e.g. @smoke (comma-separated, empty: all)')
    string(name: 'DOMAINS', defaultValue: '', description: 'Only tests of these domains, e.g. trading,banking (requirements/domains.yml; empty: all)')
    booleanParam(name: 'RUN_E2E', defaultValue: true, description: 'Run the end-to-end tests')
    booleanParam(name: 'PUSH_OCTANE', defaultValue: false, description: 'Send the results of tests that name a library case (testCase) to Octane')
    string(name: 'AGENT_LABEL', defaultValue: 'linux', description: 'Jenkins agent label')
  }

  tools {
    nodejs 'node-24' // NodeJS plugin: tool installation named "node-24"
  }

  options {
    timestamps()
    timeout(time: 2, unit: 'HOURS')
    buildDiscarder(logRotator(numToKeepStr: '30', artifactNumToKeepStr: '10'))
    disableConcurrentBuilds(abortPrevious: true)
    // branch jobs of this multibranch project may copy the Serenity/JS history of main (no other jobs)
    copyArtifactPermission(env.JOB_NAME.replaceAll('/[^/]+$', '/*'))
  }

  triggers {
    // nightly regression on main; PRs and pushes are built via the Bitbucket webhook
    cron(env.BRANCH_NAME == 'main' ? 'H 2 * * 1-5' : '')
  }

  environment {
    CI = 'true'
    HUSKY = '0'
    NPM_CONFIG_AUDIT = 'false'
    NPM_CONFIG_FUND = 'false'
    // Nexus raw proxy for Playwright browser downloads, set as global Jenkins variable
    PLAYWRIGHT_DOWNLOAD_HOST = "${env.PLAYWRIGHT_DOWNLOAD_HOST ?: ''}"
  }

  stages {
    stage('Validate parameters') {
      steps {
        script {
          validateParameters()
        }
      }
    }

    stage('Restore report history') {
      steps {
        // reports of earlier builds must not show up again – only their history (test-runs) is restored
        sh 'rm -rf projects/*/target serenity-history.tar.gz target/cova-reports'
        script {
          if (restoreSerenityHistory()) {
            sh 'tar -xzf serenity-history.tar.gz && rm -f serenity-history.tar.gz'
          }
        }
      }
    }

    stage('Install') {
      steps {
        // .npmrc pointing to the Nexus npm group (Config File Provider plugin, file id "cova-npmrc")
        configFileProvider([configFile(fileId: 'cova-npmrc', variable: 'NPM_CONFIG_USERCONFIG')]) {
          sh 'node --version && npm --version'
          sh 'npm ci'
        }
      }
    }

    stage('Verify') {
      steps {
        // lint, format check, build, typecheck, unit tests with coverage – the same script as the pre-push hook;
        // a package below its thresholds (vitest.config.mts) fails the build
        sh 'npm run verify'
        // known vulnerabilities in runtime dependencies mark the build unstable, they don't block it
        configFileProvider([configFile(fileId: 'cova-npmrc', variable: 'NPM_CONFIG_USERCONFIG')]) {
          catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
            sh 'npm audit --omit=dev --audit-level=high'
          }
        }
      }
      post {
        always {
          // Coverage plugin: trend and per-file view of the unit test coverage of the framework packages
          recordCoverage(
            id: 'unit-coverage',
            name: 'Unit test coverage',
            tools: [[parser: 'COBERTURA', pattern: 'packages/*/coverage/cobertura-coverage.xml']],
            sourceDirectories: [[path: 'packages']],
            sourceCodeRetention: 'LAST_BUILD',
            skipPublishingChecks: true,
          )
        }
      }
    }

    // pull requests: which commits cova ai sessions helped with (AI-Assisted trailer), for the reviewer – works with
    // any git host; an AI-assisted change to guard-rail files (rules, environments, hooks …) marks the build unstable
    stage('AI-assisted changes') {
      when { changeRequest() }
      steps {
        catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
          sh '''
            git fetch --no-tags origin "+refs/heads/$CHANGE_TARGET:refs/remotes/origin/$CHANGE_TARGET"
            status=0
            npx cova ai commits "origin/$CHANGE_TARGET" --strict > ai-assisted-changes.md || status=$?
            cat ai-assisted-changes.md
            exit $status
          '''
        }
        archiveArtifacts artifacts: 'ai-assisted-changes.md', allowEmptyArchive: true
      }
    }

    stage('Documentation') {
      steps {
        sh 'npm run build -w @comdirect-qa/cova-docs'
        sh 'tar -czf cova-docs.tar.gz -C docs/.vitepress/dist .'
        archiveArtifacts artifacts: 'cova-docs.tar.gz', fingerprint: true
      }
    }

    stage('Browsers') {
      when { expression { params.RUN_E2E } }
      steps {
        // System libraries are installed once per agent by an admin: sudo npx playwright install-deps
        withEnv(["COVA_BROWSER_INSTALLATIONS=${browserInstallations()}"]) {
          sh 'npx playwright install $COVA_BROWSER_INSTALLATIONS' // validated names, word splitting intended
        }
      }
    }

    stage('End-to-end') {
      when { expression { params.RUN_E2E } }
      steps {
        script {
          // address patterns of the systems, found by every project in .env of the repository root: cova-addresses-env
          withCredentials([file(credentialsId: 'cova-addresses-env', variable: 'COVA_ADDRESSES_FILE')]) {
            sh 'umask 077; cp "$COVA_ADDRESSES_FILE" .env'
          }
          // one "Secret file" credential per stage with the variables of all projects: cova-<stage>-env
          def credentials = stageList().collect { stage ->
            file(credentialsId: "cova-${stage}-env", variable: "COVA_ENV_FILE_${stage.toUpperCase()}")
          }

          withCredentials(credentials) {
            stageList().each { stage ->
              projectList().each { project ->
                withEnv(["COVA_STAGE=${stage}", "COVA_PROJECT=${project}"]) {
                  // readable by the build user only
                  sh '''
                    umask 077
                    source_file="$(printenv "COVA_ENV_FILE_$(printf '%s' "$COVA_STAGE" | tr '[:lower:]' '[:upper:]')")"
                    cp "$source_file" "projects/$COVA_PROJECT/.env.$COVA_STAGE"
                  '''
                }
              }
            }

            def selection = [
              "COVA_TEST_ENV=${stageList().join(',')}",
              "COVA_BROWSERS=${browserList().join(',')}",
              "COVA_TAGS=${tagList().join(',')}",
              "COVA_DOMAINS=${domainList().join(',')}",
            ]
            def runs = projectList().collectEntries { project ->
              [(project): {
                dir("projects/${project}") {
                  withEnv(selection) {
                    sh 'npx cova doctor --env "$COVA_TEST_ENV"'
                    // one run per stage, one after another: reports and history in target/<stage>/
                    sh '''
                      set -- --env "$COVA_TEST_ENV"
                      if [ -n "$COVA_BROWSERS" ]; then set -- "$@" --browsers "$COVA_BROWSERS"; fi
                      if [ -n "$COVA_TAGS" ]; then set -- "$@" --tag "$COVA_TAGS"; fi
                      if [ -n "$COVA_DOMAINS" ]; then set -- "$@" --domain "$COVA_DOMAINS"; fi
                      npx cova run "$@"
                    '''
                  }
                }
              }]
            }
            runs.failFast = false
            parallel runs
          }
        }
      }
      post {
        always {
          junit allowEmptyResults: true, testResults: 'projects/*/target/*/junit/*.xml'
          archiveArtifacts allowEmptyArchive: true, artifacts: 'projects/*/target/*/serenity-report/**, projects/*/target/*/playwright-report/**'
          // one overview page with a tile per project × stage, linking to its Serenity/JS report with history
          sh 'npx cova report --collect target/cova-reports -p all --no-interactive || true'
          script {
            // results to Octane – the official record (docs/guide/releases.md); only from here, never from a workstation.
            // "Secret file" credential cova-octane-env: OCTANE_URL, OCTANE_SHARED_SPACE, OCTANE_WORKSPACE,
            // OCTANE_CLIENT_ID, OCTANE_CLIENT_SECRET of an API key with the role to write test results
            if (params.PUSH_OCTANE) {
              withCredentials([file(credentialsId: 'cova-octane-env', variable: 'COVA_OCTANE_ENV')]) {
                stageList().each { stage ->
                  projectList().each { project ->
                    withEnv(["COVA_STAGE=${stage}", "COVA_PROJECT=${project}"]) {
                      sh '''
                        set -a; . "$COVA_OCTANE_ENV"; set +a
                        npx cova octane push -p "$COVA_PROJECT" -s "$COVA_STAGE" --no-interactive || echo "Octane push of $COVA_PROJECT on $COVA_STAGE failed"
                      '''
                    }
                  }
                }
              }
            }
          }
          publishHTML(target: [
            reportName: 'COVA Reports',
            reportDir: 'target/cova-reports',
            reportFiles: 'index.html',
            reportTitles: 'Serenity/JS reports per project and stage',
            keepAll: true,
            alwaysLinkToLastBuild: true,
            allowMissing: true,
          ])
        }
      }
    }
  }

  post {
    always {
      // never leave credentials in the workspace
      sh 'rm -f .env'
      sh "find projects -maxdepth 2 -name '.env.*' ! -name '.env.example' -delete || true"
      // carry the Serenity/JS history of every project × stage forward – also of those not run in this build
      sh '''
        history="$(find projects -mindepth 5 -maxdepth 5 -type d -path 'projects/*/target/*/serenity-report/test-runs' | sort)"
        rm -f serenity-history.tar.gz
        if [ -n "$history" ]; then tar -czf serenity-history.tar.gz $history; fi
      '''
      archiveArtifacts allowEmptyArchive: true, artifacts: 'serenity-history.tar.gz'
    }
  }
}
