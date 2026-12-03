import js from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 20 }, // ramp up to 20 users
    { duration: '1m', target: 20 },  // stay at 20 users
    { duration: '10s', target: 0 },  // ramp down
  ],
  thresholds: {
    http_req_duration: ['p(50)<100', 'p(95)<300'], // p50 < 100ms, p95 < 300ms
  },
};

export default function () {
  const url = 'http://localhost:8080/v1/jobs?keyword=Engineer&page=0&size=10';
  const res = js.get(url);
  check(res, {
    'status is 200': (r) => r.status === 200,
    'response time < 300ms': (r) => r.timings.duration < 300,
  });
  sleep(1);
}
