const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const inventory = [
  { branchId: 1, medicineId: 18, medicineName: 'Panadol', batchNumber: 'P-2027-04', expiryDate: '2027-04-30', quantity: 42 },
  { branchId: 1, medicineId: 21, medicineName: 'Augmentin', batchNumber: 'A-2026-12', expiryDate: '2026-12-20', quantity: 5 },
  { branchId: 2, medicineId: 18, medicineName: 'Panadol', batchNumber: 'P-2027-06', expiryDate: '2027-06-15', quantity: 120 },
  { branchId: 2, medicineId: 30, medicineName: 'Brufen', batchNumber: 'B-2026-12', expiryDate: '2026-12-10', quantity: 3 },
];

export async function mockRequest(path, options = {}) {
  await delay(500);
  const [route, queryString] = path.split('?');
  const params = new URLSearchParams(queryString || '');
  const method = options.method || 'GET';

  if (route === '/auth/login' && method === 'POST') {
    const { email, password } = JSON.parse(options.body);
    if (email === 'admin@test.com' && password === '123456') {
      return { accessToken: 'mock-token', user: { id: 1, name: 'Salah', role: 'branch_manager', branchId: 1 } };
    }
    const err = new Error('Invalid email or password');
    err.status = 401;
    throw err;
  }

  if (route === '/inventory') {
    const branchId = params.get('branchId');
    const items = branchId ? inventory.filter((i) => String(i.branchId) === branchId) : inventory;
    return { items, pagination: { page: 1, limit: 20, total: items.length } };
  }

  throw new Error(`Mock not implemented: ${route}`);
}