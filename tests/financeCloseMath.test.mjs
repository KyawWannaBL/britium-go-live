import assert from 'node:assert/strict';
import {calculateClose,calculateFunding,calculateCustody} from '../src/lib/financeCloseMath.ts';
const x={opening:30,injection:20,fee:12,principal:100,otherIn:0,nonPayroll:5,payroll:12,merchantPaid:80,capital:0,transfers:0,otherOut:0,counted:65,merchantHeld:20,otherHeld:5};
assert.deepEqual(calculateClose(x),{expected:65,variance:0,free:40,balanced:true});
assert.equal(calculateClose({...x,counted:64}).balanced,false);assert.equal(calculateClose({...x,merchantHeld:66}).balanced,false);assert.equal(calculateClose({...x,fee:-1}),null);
assert.equal(calculateFunding(10,4,8,6,4,2),2);assert.equal(calculateFunding(10,4,8,6,5,2),null);assert.equal(calculateFunding(100,4,8,6,4,2),0);assert.equal(calculateFunding(10,4,8,3,4,2),null);
assert.deepEqual(calculateCustody(5,100,10,90,0,4),{expected:5,variance:1});assert.deepEqual(calculateCustody(5,100,10,90,-1,4),{expected:4,variance:0});assert.equal(calculateCustody(5,100,-1,90,0,4),null);
console.log('PASS: 11 assertions — cash bridge, invalid/imbalanced balances, restricted custody, funding floor, KS adjustment');
