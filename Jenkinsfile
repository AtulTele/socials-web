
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
        stage('Checkout') {
            steps {
                checkout scm
                echo 'SocialSphere source code checked out.'
            }
        }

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
                '''
            }
        }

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
    }

    post {
        success {
            echo 'SocialSphere CI pipeline completed successfully.'
        }

        failure {
            echo 'SocialSphere CI pipeline failed. Check the stage logs.'
        }

        always {
            echo 'SocialSphere pipeline execution finished.'
        }
    }
}
