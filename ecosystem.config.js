module.exports = {
  apps: [
    {
      name: 'cinemax-server',
      script: 'server.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M',
      error_file: './logs/server-error.log',
      out_file: './logs/server-out.log',
      time: true,
    },
    {
      name: 'cinemax-bot',
      script: 'bot.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M',
      error_file: './logs/bot-error.log',
      out_file: './logs/bot-out.log',
      time: true,
    },
  ],
};