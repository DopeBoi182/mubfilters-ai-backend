# Backend (Express)

This API is deployable as an independent service.

## Local run

1. Install dependencies:
   - `npm install`
2. Create env file:
   - `cp .env.example .env`
3. Set required values:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `OPENAI_API_KEY`
   - `FRONTEND_URLS`
   - `AI_KNOWLEDGE_FILE`
4. Start:
   - `npm run dev`

## Required environment variables

- `PORT` - API port (default `5000`)
- `MONGODB_URI` - MongoDB connection string
- `JWT_SECRET` - JWT signing secret
- `OPENAI_API_KEY` - OpenAI API key
- `OPENAI_MODEL` - model name (default `gpt-4.1-mini`)
- `FRONTEND_URLS` - comma-separated allowed frontend origins for CORS
  - example: `https://your-frontend-domain.com,https://staging-frontend-domain.com`
- `AI_KNOWLEDGE_FILE` - text file used as the only knowledge source for AI replies
  - default: `src/knowledge/mubfilters.com.txt`

## AI knowledge gate behavior

- The assistant only answers using data from `AI_KNOWLEDGE_FILE`.
- If the user asks something not present in that file, it returns a fallback message.
- Keep `src/knowledge/mubfilters.com.txt` aligned with your website content.

## Deploy independently

Deploy this folder (`backend`) as its own project/app.

- Start command: `npm run start`
- Health check: `GET /api/health`
- Node version: 18+ recommended
