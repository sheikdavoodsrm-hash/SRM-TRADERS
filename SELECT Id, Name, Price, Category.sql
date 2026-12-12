SELECT Id, Name, Price, Category
FROM Products
WHERE Category = @Category;
public async Task<List<Product>> GetByCategoryAsync(string category)
{
    return await _db.Products
        .Where(p => p.Category == category)
        .AsNoTracking()
        .ToListAsync();
}<select @bind="selectedCategory">
    <option value="">All</option>
    <option value="Electronics">Electronics</option>
    <option value="Books">Books</option>
</select>
<button @onclick="LoadFiltered">Filter</button>

@code {
    private string selectedCategory = "";
    private List<Product> products = new();

    private async Task LoadFiltered()
    {
        products = string.IsNullOrEmpty(selectedCategory)
            ? await ProductService.GetAllAsync()
            : await ProductService.GetByCategoryAsync(selectedCategory);
    }
}private void btnFilter_Click(object sender, EventArgs e)
{
    var category = cmbCategory.SelectedItem?.ToString();
    using var db = new AppDbContext();
    var query = db.Products.AsQueryable();
    if (!string.IsNullOrEmpty(category))
        query = query.Where(p => p.Category == category);
    dgvProducts.DataSource = query.ToList();
}// Express
app.get('/api/products', async (req, res) => {
  const { category } = req.query;
  let query = 'SELECT * FROM Products';
  const params = [];
  if (category) { query += ' WHERE Category = ?'; params.push(category); }
  const [rows] = await db.execute(query, params);
  res.json(rows);
});function ProductList() {
  const [category, setCategory] = useState('');
  const [products, setProducts] = useState([]);

  const loadFiltered = async () => {
    const url = category ? `/api/products?category=${encodeURIComponent(category)}` : '/api/products';
    const res = await fetch(url);
    setProducts(await res.json());
  };

  return (
    <div>
      <select value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">All</option>
        <option value="Electronics">Electronics</option>
        <option value="Books">Books</option>
      </select>
      <button onClick={loadFiltered}>Filter</button>
      <ul>{products.map(p => <li key={p.Id}>{p.Name}</li>)}</ul>
    </div>
  );
}-- Parameterized (SQL injection தடுக்க)
SELECT Id, Name, Price, Category
FROM Products
WHERE Category = @Category;public async Task<List<Product>> GetByCategoryAsync(string category)
{
    return await _db.Products
        .Where(p => p.Category == category)
        .AsNoTracking()
        .ToListAsync();
}<select @bind="selectedCategory">
    <option value="">All</option>
    <option value="Electronics">Electronics</option>
    <option value="Books">Books</option>
</select>

<button @onclick="LoadFiltered">Filter</button>

@code {
    private string selectedCategory = "";
    private List<Product> products = new();

    private async Task LoadFiltered()
    {
        products = string.IsNullOrEmpty(selectedCategory)
            ? await ProductService.GetAllAsync()
            : await ProductService.GetByCategoryAsync(selectedCategory);
    }
}private void btnFilter_Click(object sender, EventArgs e)
{
    var category = cmbCategory.SelectedItem?.ToString();
    using var db = new AppDbContext();

    var query = db.Products.AsQueryable();
    if (!string.IsNullOrEmpty(category))
        query = query.Where(p => p.Category == category);

    dgvProducts.DataSource = query.ToList();
}// Express
app.get('/api/products', async (req, res) => {
  const { category } = req.query;
  let sql = 'SELECT * FROM Products';
  const params = [];
  if (category) {
    sql += ' WHERE Category = ?';
    params.push(category);
  }
  const [rows] = await db.execute(sql, params);
  res.json(rows);
});function ProductList() {
  const [category, setCategory] = useState('');
  const [products, setProducts] = useState([]);

  const loadFiltered = async () => {
    const url = category
      ? `/api/products?category=${encodeURIComponent(category)}`
      : '/api/products';
    const res = await fetch(url);
    setProducts(await res.json());
  };

  return (
    <div>
      <select value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">All</option>
        <option value="Electronics">Electronics</option>
        <option value="Books">Books</option>
      </select>
      <button onClick={loadFiltered}>Filter</button>
      <ul>{products.map(p => <li key={p.Id}>{p.Name}</li>)}</ul>
    </div>
  );
}