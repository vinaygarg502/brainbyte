import Ajv from 'ajv';

const ajv = new Ajv();

const schema = {
  type: 'object',
  properties: {
    filePath: { type: 'string' }
  },
  required: ['filePath']
};

const validate = ajv.compile(schema);

console.log('Type:', typeof validate);

console.log(
  'Test 1:',
  validate({
    filePath: 'calculator.js'
  })
);

console.log(
  'Test 2:',
  validate({
    filePath: 123
  })
);

console.log('Errors:', validate.errors);

// Inspect the actual generated JavaScript function
console.log(validate.toString());
const validate1 = ajv.compile(schema);
const validate2 = ajv.compile(schema);

console.log(validate1 === validate2);
