// Tyrell – build, unit tests and end-to-end tests of the comdirect projects.
// Multibranch pipeline on Bitbucket (Bitbucket Branch Source plugin), Linux agents without Docker.
// Required Jenkins setup: see docs/contributing/workstation-setup.md ("Jenkins").

def projectList() { params.PROJECTS.split(',')*.trim().findAll { it } }
def stageList() { params.TEST_ENV.split(',')*.trim().findAll { it } }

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
    stage('Install') {
      steps {
        // .npmrc pointing to the Nexus npm group (Config File Provider plugin, file id "tyrell-npmrc")
        configFileProvider([configFile(fileId: 'tyrell-npmrc', variable: 'NPM_CONFIG_USERCONFIG')]) {
          sh 'node --version && npm --version'
          sh 'npm ci'
        }
      }
    }

    stage('Verify') {
      steps {
        sh 'npm run lint'
        sh 'npm run build'
        sh 'npm run typecheck'
        sh 'npm run test:unit'
      }
    }

    stage('Changeset') {
      when { changeRequest() }
      steps {
        sh "git fetch --no-tags origin +refs/heads/${env.CHANGE_TARGET}:refs/remotes/origin/${env.CHANGE_TARGET}"
        sh "npx changeset status --since=origin/${env.CHANGE_TARGET}"
      }
    }

    stage('Documentation') {
      steps {
        sh 'npm run build -w @comdirect-qa/tyrell-docs'
        sh 'tar -czf tyrell-docs.tar.gz -C docs/.vitepress/dist .'
        archiveArtifacts artifacts: 'tyrell-docs.tar.gz', fingerprint: true
      }
    }

    stage('Browsers') {
      when { expression { params.RUN_E2E } }
      steps {
        // System libraries are installed once per agent by an admin: sudo npx playwright install-deps
        sh "npx playwright install ${params.BROWSERS ? params.BROWSERS.replace(',', ' ') : 'chromium firefox webkit'}"
      }
    }

    stage('End-to-end') {
      when { expression { params.RUN_E2E } }
      steps {
        script {
          // keep the history of the Serenity/JS report (trends) across builds – Copy Artifact plugin
          copyArtifacts(projectName: env.JOB_NAME, selector: lastCompleted(), optional: true,
            filter: 'projects/*/target/serenity-report/test-runs/**')

          // one "Secret file" credential per stage with the variables of all projects: tyrell-<stage>-env
          def credentials = stageList().collect { stage ->
            file(credentialsId: "tyrell-${stage}-env", variable: "TYRELL_ENV_FILE_${stage.toUpperCase()}")
          }

          withCredentials(credentials) {
            stageList().each { stage ->
              projectList().each { project ->
                sh "cp \"\$TYRELL_ENV_FILE_${stage.toUpperCase()}\" 'projects/${project}/.env.${stage}'"
              }
            }

            def runs = projectList().collectEntries { project ->
              [(project): {
                dir("projects/${project}") {
                  def browsers = params.BROWSERS ? "--browsers '${params.BROWSERS}'" : ''
                  def tags = params.TAGS ? "--tag '${params.TAGS}'" : ''
                  sh "npx tyrell doctor --env '${params.TEST_ENV}'"
                  sh "npx tyrell run --env '${params.TEST_ENV}' ${browsers} ${tags}"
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
