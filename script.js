// ============================================
// LIBRARY MANAGEMENT SYSTEM - SCRIPT.JS
// ============================================

const API_BASE = "http://127.0.0.1:3000/api";
const FINE_PER_DAY = 5;

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

async function readResponse(response) {
    try {
        return await response.json();
    } catch {
        return { success: false, message: "Invalid server response." };
    }
}

// ============================================
// STUDENT REGISTRATION
// ============================================

const registrationForm = document.getElementById("registrationForm");

if (registrationForm) {
    registrationForm.addEventListener("submit", async event => {
        event.preventDefault();

        const studentName = document.getElementById("studentName").value.trim();
        const studentId = document.getElementById("studentId").value.trim();
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const department = document.getElementById("department").value.trim();

        if (!studentName || !studentId || !email || !password || !department) {
            alert("Please fill all student details.");
            return;
        }

        try {
            const response = await fetch(`${API_BASE}/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    studentName,
                    studentId,
                    email,
                    password,
                    department
                })
            });

            const result = await readResponse(response);

            if (response.ok && result.success) {
                alert("Student registration successful! Please log in.");
                registrationForm.reset();
                window.location.href = "login.html";
            } else {
                alert(result.message || "Registration failed.");
            }
        } catch (error) {
            console.error(error);
            alert("Server connection failed. Make sure server.js is running.");
        }
    });
}

// ============================================
// STUDENT LOGIN
// ============================================

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async event => {
        event.preventDefault();

        const email = document.getElementById("loginEmail").value.trim();
        const password = document.getElementById("loginPassword").value;

        try {
            const response = await fetch(`${API_BASE}/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password })
            });

            const result = await readResponse(response);

            if (response.ok && result.success) {
                localStorage.setItem(
                    "loggedInStudent",
                    JSON.stringify(result.student)
                );
                alert("Login successful!");
                window.location.href = "dashboard.html";
            } else {
                alert(result.message || "Invalid email or password.");
            }
        } catch (error) {
            console.error(error);
            alert("Server connection failed. Make sure server.js is running.");
        }
    });
}

// ============================================
// STUDENT SESSION
// ============================================

function getLoggedInStudent() {
    try {
        return JSON.parse(localStorage.getItem("loggedInStudent") || "null");
    } catch {
        return null;
    }
}

// Protect the student dashboard
if (document.getElementById("content") && location.pathname.endsWith("dashboard.html")) {
    if (!getLoggedInStudent()) {
        window.location.href = "login.html";
    }
}

// ============================================
// VIEW BOOKS + SEARCH
// ============================================

let cachedAvailableBooks = [];

async function viewBooks() {
    const content = document.getElementById("content");
    if (!content) return;

    content.innerHTML = `
        <h2>📖 Available Books</h2>
        <p>Search by book title, author, or category.</p>
        <input
            type="search"
            id="bookSearch"
            placeholder="🔎 Search books..."
            oninput="searchBooks()"
            autocomplete="off"
        >
        <div id="bookResults"><p>Loading books...</p></div>
    `;

    try {
        const response = await fetch(`${API_BASE}/books`);
        const result = await readResponse(response);

        if (!response.ok || !result.success) {
            document.getElementById("bookResults").innerHTML =
                `<p>${escapeHtml(result.message || "Unable to load books.")}</p>`;
            return;
        }

        cachedAvailableBooks = Array.isArray(result.books) ? result.books : [];
        searchBooks();
    } catch (error) {
        console.error(error);
        const results = document.getElementById("bookResults");
        if (results) results.innerHTML = "<p>Server connection failed.</p>";
    }
}

function searchBooks() {
    const searchInput = document.getElementById("bookSearch");
    const results = document.getElementById("bookResults");
    if (!searchInput || !results) return;

    const query = searchInput.value.trim().toLowerCase();

    const filteredBooks = cachedAvailableBooks.filter(book =>
        [book.title, book.author, book.category].some(value =>
            String(value ?? "").toLowerCase().includes(query)
        )
    );

    if (filteredBooks.length === 0) {
        results.innerHTML = "<p>No matching books found. Try another search.</p>";
        return;
    }

    results.innerHTML = `
        <div class="books-container">
            ${filteredBooks.map(book => {
                const available = Number(book.available) === 1 ||
                                  book.available === true;
                return `
                    <div class="book-card">
                        <h3>📚 ${escapeHtml(book.title)}</h3>
                        <p><strong>Author:</strong> ${escapeHtml(book.author)}</p>
                        <p><strong>Category:</strong> ${escapeHtml(book.category)}</p>
                        <p><strong>Status:</strong>
                            <span class="${available ? "status-available" : "status-borrowed"}">
                                ${available ? "Available" : "Currently Borrowed"}
                            </span>
                        </p>
                        ${
                            available
                            ? `<button onclick="borrowBook(${Number(book.id)})">Borrow Book</button>`
                            : `<button disabled>Not Available</button>`
                        }
                    </div>
                `;
            }).join("")}
        </div>
    `;
}

// ============================================
// BORROW BOOK
// ============================================

async function borrowBook(bookId) {
    const student = getLoggedInStudent();

    if (!student) {
        alert("Please log in first.");
        window.location.href = "login.html";
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/borrow`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                studentId: student.student_id,
                bookId
            })
        });

        const result = await readResponse(response);

        if (response.ok && result.success) {
            alert(result.message || "Book borrowed successfully!");
            await viewBooks();
        } else {
            alert(result.message || "Unable to borrow this book.");
            await viewBooks();
        }
    } catch (error) {
        console.error(error);
        alert("Server connection failed.");
    }
}

// ============================================
// MY BOOKS
// ============================================

async function myBooks() {
    const student = getLoggedInStudent();
    const content = document.getElementById("content");

    if (!student) {
        alert("Please log in first.");
        window.location.href = "login.html";
        return;
    }

    if (!content) return;
    content.innerHTML = "<h2>📚 My Books</h2><p>Loading your books...</p>";

    try {
        const response = await fetch(
            `${API_BASE}/my-books/${encodeURIComponent(student.student_id)}`
        );
        const result = await readResponse(response);

        if (!response.ok || !result.success) {
            content.innerHTML = `
                <h2>📚 My Books</h2>
                <p>${escapeHtml(result.message || "Unable to load your books.")}</p>
            `;
            return;
        }

        const books = Array.isArray(result.books) ? result.books : [];

        if (books.length === 0) {
            content.innerHTML = `
                <h2>📚 My Books</h2>
                <p>You have no books borrowed currently.</p>
                <button onclick="viewBooks()">Browse Available Books</button>
            `;
            return;
        }

        content.innerHTML = `
            <h2>📚 My Books</h2>
            <p>Fine rate: ₹${FINE_PER_DAY} per overdue day.</p>
            <div class="books-container">
                ${books.map(book => {
                    const overdueDays = Number(book.overdue_days || 0);
                    const fine = Number(book.calculated_fine || 0);
                    const paid = Number(book.fine_paid) === 1;

                    return `
                        <div class="book-card">
                            <h3>📖 ${escapeHtml(book.title)}</h3>
                            <p><strong>Author:</strong> ${escapeHtml(book.author)}</p>
                            <p><strong>Borrowed:</strong> ${escapeHtml(book.borrow_date)}</p>
                            <p><strong>Due date:</strong> ${escapeHtml(book.due_date)}</p>
                            <p><strong>Overdue days:</strong> ${overdueDays}</p>
                            <p><strong>Fine:</strong> ₹${fine}</p>
                            <p><strong>Fine status:</strong> ${fine > 0 ? (paid ? "Paid" : "Unpaid") : "No fine"}</p>
                            <button onclick="readBook(${Number(book.book_id)})">Read Book</button>
                            <button onclick="returnBook(${Number(book.borrow_id)}, ${Number(book.book_id)})">
                                Return Book
                            </button>
                        </div>
                    `;
                }).join("")}
            </div>
        `;
    } catch (error) {
        console.error(error);
        content.innerHTML = "<h2>My Books</h2><p>Server connection failed.</p>";
    }
}

// ============================================
// RETURN BOOK
// The dashboard card calls returnBook() without IDs,
// so show My Books when no specific book is selected.
// ============================================

async function returnBook(borrowId, bookId) {
    if (!borrowId || !bookId) {
        await myBooks();
        return;
    }

    const confirmed = confirm("Do you want to return this book?");
    if (!confirmed) return;

    try {
        const response = await fetch(`${API_BASE}/return`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ borrowId, bookId })
        });

        const result = await readResponse(response);

        if (response.ok && result.success) {
            alert(result.message || "Book returned successfully.");
            if (Number(result.fine || 0) > 0) {
                alert(`Please pay the fine of ₹${Number(result.fine)} to the library admin.`);
            }
            await myBooks();
        } else {
            alert(result.message || "Unable to return book.");
        }
    } catch (error) {
        console.error(error);
        alert("Server connection failed.");
    }
}

// ============================================
// READ BOOK
// ============================================

async function readBook(bookId) {
    const content = document.getElementById("content");
    if (!content) return;

    try {
        const response = await fetch(`${API_BASE}/books`);
        const result = await readResponse(response);

        if (!response.ok || !result.success) {
            alert("Unable to open this book.");
            return;
        }

        const book = result.books.find(item => Number(item.id) === Number(bookId));

        if (!book) {
            alert("Book content was not found.");
            return;
        }

        showBookContent(book);
    } catch (error) {
        console.error(error);
        alert("Server connection failed.");
    }
}

function showBookContent(book) {
    const content = document.getElementById("content");
    if (!content) return;

    content.innerHTML = `
        <h2>📖 ${escapeHtml(book.title)}</h2>
        <p><strong>Author:</strong> ${escapeHtml(book.author)}</p>
        <p><strong>Category:</strong> ${escapeHtml(book.category)}</p>
        <div class="book-content">
            ${escapeHtml(book.content || "No reading content has been added for this book.")}
        </div>
        <button onclick="myBooks()">⬅ Back to My Books</button>
    `;
}

// ============================================
// STUDENT SEARCH (ADMIN PAGE CAN USE THIS)
// ============================================

async function searchStudents() {
    const searchInput = document.getElementById("studentSearch");
    const results = document.getElementById("studentResults");
    if (!searchInput || !results) return;

    const query = searchInput.value.trim();

    try {
        const response = await fetch(
            `${API_BASE}/admin/students?search=${encodeURIComponent(query)}`
        );
        const result = await readResponse(response);

        if (!response.ok || !result.success) {
            results.innerHTML = "<p>Unable to search students.</p>";
            return;
        }

        if (!result.students.length) {
            results.innerHTML = "<p>No matching students found.</p>";
            return;
        }

        results.innerHTML = `
            <div class="books-container">
                ${result.students.map(student => `
                    <div class="book-card">
                        <h3>${escapeHtml(student.student_name)}</h3>
                        <p><strong>Student ID:</strong> ${escapeHtml(student.student_id)}</p>
                        <p><strong>Email:</strong> ${escapeHtml(student.email)}</p>
                        <p><strong>Department:</strong> ${escapeHtml(student.department)}</p>
                    </div>
                `).join("")}
            </div>
        `;
    } catch (error) {
        console.error(error);
        results.innerHTML = "<p>Server connection failed.</p>";
    }
}

// ============================================
// LOGOUT
// ============================================

function logout() {
    localStorage.removeItem("loggedInStudent");
    window.location.href = "login.html";
}