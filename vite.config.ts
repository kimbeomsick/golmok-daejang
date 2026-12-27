import { defineConfig } from 'vite'

// GitHub Pages는 /저장소이름/ 아래에서 열리므로 파일을 상대 경로로 부른다.
export default defineConfig({ base: './' })
