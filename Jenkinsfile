
pipeline {
    agent {
        label 'socialsphere-v2'
    }

    options {
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
        skipDefaultCheckout(true)
    }

    environment {
        BACKEND_IMAGE = 'socialsphere-backend'
        FRONTEND_IMAGE = 'socialsphere-frontend'
        DOCKERHUB_USER = 'atultele'
    }

    stages {

        // ==========================================
        // 1. CHECKOUT
        // ==========================================
        stage('Checkout') {
            steps {
                checkout scm
                echo 'SocialSphere source code checked out.'
            }
        }

        // ==========================================
        // 2. BACKEND CI
        // ==========================================
        stage('Backend CI') {
            steps {
                dir('backend') {
                    sh '''
                        set -eu

                        echo "Installing backend dependencies..."
                        npm ci

                        echo "Building backend TypeScript..."
                        npm run build
                    '''
                }
            }
        }

        // ==========================================
        // 3. FRONTEND CI
        // ==========================================
        stage('Frontend CI') {
            steps {
                dir('frontend') {
                    sh '''
                        set -eu

                        echo "Installing frontend dependencies..."
                        npm ci

                        echo "Building frontend..."
                        npm run build
                    '''
                }
            }
        }

        // ==========================================
        // 4. DOCKER BUILD
        // ==========================================
        stage('Docker Build') {
            steps {
                sh '''
                    set -eu

                    IMAGE_TAG="${BUILD_NUMBER}"

                    echo "Building backend Docker image..."
                    docker build \
                        -t "${BACKEND_IMAGE}:${IMAGE_TAG}" \
                        -f backend/Dockerfile \
                        backend

                    echo "Building frontend Docker image..."
                    docker build \
                        -t "${FRONTEND_IMAGE}:${IMAGE_TAG}" \
                        -f nginx/Dockerfile \
                        .

                    echo "Docker images built successfully."
                '''
            }
        }

        // ==========================================
        // 5. DOCKER HUB PUSH
        // ==========================================
        stage('Docker Hub Push') {
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-creds',
                        usernameVariable: 'DOCKER_USER',
                        passwordVariable: 'DOCKER_TOKEN'
                    )
                ]) {
                    sh '''
                        set -eu

                        IMAGE_TAG="${BUILD_NUMBER}"

                        echo "$DOCKER_TOKEN" | docker login \
                            -u "$DOCKER_USER" \
                            --password-stdin

                        trap 'docker logout >/dev/null 2>&1 || true' EXIT

                        echo "Tagging backend image..."
                        docker tag \
                            "${BACKEND_IMAGE}:${IMAGE_TAG}" \
                            "${DOCKER_USER}/${BACKEND_IMAGE}:${IMAGE_TAG}"

                        echo "Tagging frontend image..."
                        docker tag \
                            "${FRONTEND_IMAGE}:${IMAGE_TAG}" \
                            "${DOCKER_USER}/${FRONTEND_IMAGE}:${IMAGE_TAG}"

                        echo "Pushing backend image..."
                        docker push \
                            "${DOCKER_USER}/${BACKEND_IMAGE}:${IMAGE_TAG}"

                        echo "Pushing frontend image..."
                        docker push \
                            "${DOCKER_USER}/${FRONTEND_IMAGE}:${IMAGE_TAG}"

                        echo "Both images pushed successfully."
                    '''
                }
            }
        }

        // ==========================================
        // 6. DEPLOY TO PRODUCTION
        // ==========================================
        stage('Deploy to Production') {
            steps {
                withCredentials([
                    file(
                        credentialsId: 'socialsphere-backend-env',
                        variable: 'BACKEND_ENV_FILE'
                    )
                ]) {
                    sh '''
                        set -eu

                        export IMAGE_TAG="${BUILD_NUMBER}"
                        export BACKEND_ENV_FILE

                        echo "Validating deployment configuration..."
                        docker compose -p socialsphere config -q

                        echo "Pulling Docker Hub images..."
                        docker compose -p socialsphere pull

                        echo "Deploying SocialSphere..."
                        docker compose -p socialsphere up -d --remove-orphans

                        echo "Checking container status..."
                        docker compose -p socialsphere ps

                        echo "Production deployment completed."
                    '''
                }
            }
        }
    }

    // ==========================================
    // POST BUILD ACTIONS
    // ==========================================
    post {
        success {
            echo 'SocialSphere CI/CD pipeline completed successfully.'
            echo 'Docker images built, pushed and deployed.'
        }

        failure {
            echo 'SocialSphere CI/CD pipeline failed. Starting AI analysis.'

            script {
                try {
                    withCredentials([
                        usernamePassword(
                            credentialsId: 'jenkins-api-token',
                            usernameVariable: 'JENKINS_USER',
                            passwordVariable: 'JENKINS_TOKEN'
                        )
                    ]) {
                        sh '''
                            set +x
                            trap 'rm -f build.log' EXIT

                            INTERNAL_BUILD_URL=$(printf '%s' "$BUILD_URL" |
                                sed 's#http://localhost:8081/#http://jenkins:8080/#')

                            curl -fsS --max-time 30 \
                                --user "$JENKINS_USER:$JENKINS_TOKEN" \
                                "${INTERNAL_BUILD_URL}consoleText" \
                                -o build.log

                            node ci/ai/analyze-build.js build.log ai-analysis.md
                        '''
                    }

                    archiveArtifacts(
                        artifacts: 'ai-analysis.md',
                        allowEmptyArchive: true
                    )

                    echo 'SocialSphere AI failure analysis completed.'
                } catch (err) {
                    echo "AI analysis could not be completed: ${err.getMessage()}"
                    echo 'Original Jenkins build failure remains unchanged.'
                }
            }
        }

        always {
            echo 'SocialSphere pipeline execution finished.'
        }
    }
}
