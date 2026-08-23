const app = require('./app');

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(`MYFITNESS - SALES TEAM Expense Management API listening on port ${PORT}`);
});
