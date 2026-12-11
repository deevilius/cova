// Voight – build, unit tests and end-to-end tests of the comdirect projects.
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
    requireValid('TEST_ENV', stage, stage in ['dev', 'int', 'abn', 'prod'])
  }
  for (browser in browserList()) {
    requireValid('BROWSERS', browser, browser in ['chromium', 'firefox', 'webkit', 'mobile-chrome', 'mobile-safari'])
  }
  for (tag in tagList()) {
    requireValid('TAGS', tag, tag ==~ /@?[A-Za-z0-9_-]+/)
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

pipeline {
  agent { label "${params.AGENT_LABEL ?: 'linux'}" }

  parameters {
    string(name: 'PROJECTS', defaultValue: 'comdirect-web,comdirect-api,protrader', description: 'Test projects under projects/ (comma-separated)')
    string(name: 'TEST_ENV', defaultValue: 'int', description: 'Stages: dev, int, abn, prod (comma-separated)')
    string(name: 'BROWSERS', defaultValue: '', description: 'Browsers, e.g. chromium,firefox (empty: as configured per project)')
    string(name: 'TAGS', defaultValue: '', description: 'Only tests with these tags, e.g. @smoke (comma-separated, empty: all)')
    booleanParam(name: 'RUN_E2E', defaultValue: true, description: 'Run the end-to-end tests')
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

    stage('Install') {
      steps {
        // .npmrc pointing to the Nexus npm group (Config File Provider plugin, file id "voight-npmrc")
        configFileProvider([configFile(fileId: 'voight-npmrc', variable: 'NPM_CONFIG_USERCONFIG')]) {
          sh 'node --version && npm --version'
          sh 'npm ci'
        }
      }
    }

    stage('Verify') {
      steps {
        sh 'npm run lint'
        sh 'npm run format:check'
        sh 'npm run build'
        sh 'npm run typecheck'
        sh 'npm run test:unit'
        // known vulnerabilities in runtime dependencies mark the build unstable, they don't block it
        configFileProvider([configFile(fileId: 'voight-npmrc', variable: 'NPM_CONFIG_USERCONFIG')]) {
          catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
            sh 'npm audit --omit=dev --audit-level=high'
          }
        }
      }
    }

    stage('Changeset') {
      when { changeRequest() }
      steps {
        sh 'git fetch --no-tags origin "+refs/heads/$CHANGE_TARGET:refs/remotes/origin/$CHANGE_TARGET"'
        sh 'npx changeset status --since="origin/$CHANGE_TARGET"'
      }
    }

    stage('Documentation') {
      steps {
        sh 'npm run build -w @comdirect-qa/voight-docs'
        sh 'tar -czf voight-docs.tar.gz -C docs/.vitepress/dist .'
        archiveArtifacts artifacts: 'voight-docs.tar.gz', fingerprint: true
      }
    }

    stage('Browsers') {
      when { expression { params.RUN_E2E } }
      steps {
        // System libraries are installed once per agent by an admin: sudo npx playwright install-deps
        withEnv(["VOIGHT_BROWSER_INSTALLATIONS=${browserInstallations()}"]) {
          sh 'npx playwright install $VOIGHT_BROWSER_INSTALLATIONS' // validated names, word splitting intended
        }
      }
    }

    stage('End-to-end') {
      when { expression { params.RUN_E2E } }
      steps {
        script {
          // keep the history of the Serenity/JS report (trends) across builds – Copy Artifact plugin
          copyArtifacts(projectName: env.JOB_NAME, selector: lastCompleted(), optional: true,
            filter: 'projects/*/target/serenity-report/test-runs/**')

          // one "Secret file" credential per stage with the variables of all projects: voight-<stage>-env
          def credentials = stageList().collect { stage ->
            file(credentialsId: "voight-${stage}-env", variable: "VOIGHT_ENV_FILE_${stage.toUpperCase()}")
          }

          withCredentials(credentials) {
            stageList().each { stage ->
              projectList().each { project ->
                withEnv(["VOIGHT_STAGE=${stage}", "VOIGHT_PROJECT=${project}"]) {
                  // readable by the build user only
                  sh '''
                    umask 077
                    source_file="$(printenv "VOIGHT_ENV_FILE_$(printf '%s' "$VOIGHT_STAGE" | tr '[:lower:]' '[:upper:]')")"
                    cp "$source_file" "projects/$VOIGHT_PROJECT/.env.$VOIGHT_STAGE"
                  '''
                }
              }
            }

            def selection = [
              "VOIGHT_TEST_ENV=${stageList().join(',')}",
              "VOIGHT_BROWSERS=${browserList().join(',')}",
              "VOIGHT_TAGS=${tagList().join(',')}",
            ]
            def runs = projectList().collectEntries { project ->
              [(project): {
                dir("projects/${project}") {
                  withEnv(selection) {
                    sh 'npx voight doctor --env "$VOIGHT_TEST_ENV"'
                    sh '''
                      set -- --env "$VOIGHT_TEST_ENV"
                      if [ -n "$VOIGHT_BROWSERS" ]; then set -- "$@" --browsers "$VOIGHT_BROWSERS"; fi
                      if [ -n "$VOIGHT_TAGS" ]; then set -- "$@" --tag "$VOIGHT_TAGS"; fi
                      npx voight run "$@"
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
          junit allowEmptyResults: true, testResults: 'projects/*/target/junit/*.xml'
          archiveArtifacts allowEmptyArchive: true, artifacts: 'projects/*/target/serenity-report/**, projects/*/target/playwright-report/**'
          script {
            projectList().each { project ->
              publishHTML(target: [
                reportName: "Serenity ${project}",
                reportDir: "projects/${project}/target/serenity-report",
                reportFiles: 'index.html',
                keepAll: true,
                alwaysLinkToLastBuild: true,
                allowMissing: true,
              ])
            }
          }
        }
      }
    }
  }

  post {
    always {
      // never leave credentials in the workspace
      sh "find projects -maxdepth 2 -name '.env.*' ! -name '.env.example' -delete || true"
    }
  }
}
