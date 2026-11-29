pipeline {
    agent {
        label 'socialsphere'
    }

    options {
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
        skipDefaultCheckout(true)
    }

    environment {
        BACKEND_IMAGE = 'socialsphere-backend'
        FRONTEND_IMAGE = 'socialsphere-frontend'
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
                        echo "Installing frontend dependencies..."
                        npm ci

                        echo "Running ESLint..."
                        npm run lint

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
