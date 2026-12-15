// ============================================
// LIBRARY MANAGEMENT SYSTEM - SERVER.JS
// Node.js + Express + MySQL
// ============================================

const express = require("express");
const mysql = require("mysql2/promise");
const cors = require("cors");

const app = express();
const PORT = 3000;
const LOAN_DAYS = 7;
const FINE_PER_DAY = 5;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const db = mysql.createPool({
    host: "localhost",
    user: "root",
    password: "Library@123",
    database: "library_management",
    waitForConnections: true,
    connectionLimit: 10
});

app.get("/", (req, res) => {
    res.send("Library Management System Backend is Running!");
});

// ============================================
// STUDENT REGISTRATION
// ============================================

app.post("/api/register", async (req, res) => {
    try {
        const { studentName, studentId, email, password, department } = req.body;

        if (!studentName || !studentId || !email || !password || !department) {
            return res.status(400).json({
                success: false,
                message: "Please fill all student details."
            });
        }

        await db.execute(
            `INSERT INTO students
             (student_name, student_id, email, password, department)
             VALUES (?, ?, ?, ?, ?)`,
            [
                studentName.trim(),
                studentId.trim(),
                email.trim(),
                password,
                department.trim()
            ]
        );

        res.status(201).json({
            success: true,
            message: "Student Registration Successful!"
        });
    } catch (error) {
        console.error("Registration Error:", error.message);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Student ID or email already exists."
            });
        }

        res.status(500).json({
            success: false,
            message: "Registration failed. Check the server terminal."
        });
    }
});

// ============================================
// STUDENT LOGIN
// ============================================

app.post("/api/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        const [students] = await db.execute(
            `SELECT id, student_name, student_id, email, department
             FROM students
             WHERE email = ? AND password = ?`,
            [email.trim(), password]
        );

        if (students.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        res.json({
            success: true,
            message: "Login successful!",
            student: students[0]
        });
    } catch (error) {
        console.error("Login Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Login failed."
        });
    }
});

// ============================================
// SEARCH BOOKS
// Searches title, author and category.
// Returns both available and borrowed books.
// ============================================

app.get("/api/books", async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const pattern = `%${search}%`;

        const [books] = await db.execute(
            `SELECT id, title, author, category, available, content
             FROM books
             WHERE (? = ''
                OR title LIKE ?
                OR author LIKE ?
                OR category LIKE ?)
             ORDER BY title`,
            [search, pattern, pattern, pattern]
        );

        res.json({ success: true, books });
    } catch (error) {
        console.error("Books Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load books."
        });
    }
});

// ============================================
// BORROW BOOK
// ============================================

app.post("/api/borrow", async (req, res) => {
    let connection;

    try {
        const { studentId, bookId } = req.body;

        if (!studentId || !bookId) {
            return res.status(400).json({
                success: false,
                message: "Student ID or Book ID is missing."
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [students] = await connection.execute(
            "SELECT student_id FROM students WHERE student_id = ?",
            [studentId]
        );

        if (students.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: "Student was not found. Please log in again."
            });
        }

        const [books] = await connection.execute(
            "SELECT id, available FROM books WHERE id = ? FOR UPDATE",
            [bookId]
        );

        if (books.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: "Book was not found."
            });
        }

        if (Number(books[0].available) !== 1) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: "This book is currently unavailable."
            });
        }

        await connection.execute(
            `INSERT INTO borrowed_books
             (student_id, book_id, borrow_date, due_date, fine_amount, fine_paid)
             VALUES (?, ?, CURDATE(),
                     DATE_ADD(CURDATE(), INTERVAL ? DAY), 0, 0)`,
            [studentId, bookId, LOAN_DAYS]
        );

        await connection.execute(
            "UPDATE books SET available = 0 WHERE id = ?",
            [bookId]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: `Book borrowed successfully! Please return it within ${LOAN_DAYS} days.`
        });
    } catch (error) {
        if (connection) await connection.rollback();

        console.error("Borrow Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to borrow book."
        });
    } finally {
        if (connection) connection.release();
    }
});

// ============================================
// STUDENT: MY BORROWED BOOKS
// ============================================

app.get("/api/my-books/:studentId", async (req, res) => {
    try {
        const [books] = await db.execute(
            `SELECT
                bb.id AS borrow_id,
                b.id AS book_id,
                b.title,
                b.author,
                b.category,
                b.content,
                bb.borrow_date,
                bb.due_date,
                bb.return_date,
                GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0) AS overdue_days,
                GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0) * ? AS calculated_fine,
                bb.fine_amount,
                bb.fine_paid,
                bb.fine_paid_date
             FROM borrowed_books bb
             JOIN books b ON b.id = bb.book_id
             WHERE bb.student_id = ?
               AND bb.return_date IS NULL
             ORDER BY bb.borrow_date DESC`,
            [FINE_PER_DAY, req.params.studentId]
        );

        res.json({
            success: true,
            finePerDay: FINE_PER_DAY,
            books
        });
    } catch (error) {
        console.error("My Books Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load your books."
        });
    }
});

// ============================================
// RETURN BOOK AND SAVE FINE
// Fine is ₹5 per day after the due date.
// ============================================

app.post("/api/return", async (req, res) => {
    let connection;

    try {
        const { borrowId, bookId } = req.body;

        if (!borrowId || !bookId) {
            return res.status(400).json({
                success: false,
                message: "Borrow ID or Book ID is missing."
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [records] = await connection.execute(
            `SELECT id, student_id, book_id, due_date, return_date
             FROM borrowed_books
             WHERE id = ?
             FOR UPDATE`,
            [borrowId]
        );

        if (records.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: "Borrow record was not found."
            });
        }

        const record = records[0];

        if (Number(record.book_id) !== Number(bookId)) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: "Book details do not match."
            });
        }

        if (record.return_date !== null) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: "This book has already been returned."
            });
        }

        const [fineRows] = await connection.execute(
            `SELECT
                GREATEST(DATEDIFF(CURDATE(), due_date), 0) AS days_late
             FROM borrowed_books WHERE id = ?`,
            [borrowId]
        );

        const daysLate = Number(fineRows[0].days_late) || 0;
        const fine = daysLate * FINE_PER_DAY;

        await connection.execute(
            `UPDATE borrowed_books
             SET return_date = CURDATE(), fine_amount = ?
             WHERE id = ?`,
            [fine, borrowId]
        );

        await connection.execute(
            "UPDATE books SET available = 1 WHERE id = ?",
            [bookId]
        );

        await connection.commit();

        res.json({
            success: true,
            overdueDays: daysLate,
            fine,
            message: fine > 0
                ? `Book returned. Late by ${daysLate} day(s). Fine due: ₹${fine}.`
                : "Book returned successfully. No fine is due."
        });
    } catch (error) {
        if (connection) await connection.rollback();

        console.error("Return Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to return book."
        });
    } finally {
        if (connection) connection.release();
    }
});

// ============================================
// ADMIN: ADD BOOK
// ============================================

app.post("/api/admin/books", async (req, res) => {
    try {
        const { title, author, category, content } = req.body;

        if (!title || !author || !category || !content) {
            return res.status(400).json({
                success: false,
                message: "Please fill all book details."
            });
        }

        await db.execute(
            `INSERT INTO books (title, author, category, content, available)
             VALUES (?, ?, ?, ?, 1)`,
            [title.trim(), author.trim(), category.trim(), content.trim()]
        );

        res.status(201).json({
            success: true,
            message: "Book added successfully!"
        });
    } catch (error) {
        console.error("Add Book Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to add book."
        });
    }
});

// ============================================
// ADMIN: VIEW ALL BOOKS
// ============================================

app.get("/api/admin/books", async (req, res) => {
    try {
        const [books] = await db.execute(
            `SELECT id, title, author, category, available, content
             FROM books ORDER BY id DESC`
        );

        res.json({ success: true, books });
    } catch (error) {
        console.error("Admin Books Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load books."
        });
    }
});

// ============================================
// ADMIN: SEARCH STUDENTS
// ============================================

app.get("/api/admin/students", async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const pattern = `%${search}%`;

        const [students] = await db.execute(
            `SELECT id, student_name, student_id, email, department
             FROM students
             WHERE (? = ''
                OR student_name LIKE ?
                OR student_id LIKE ?
                OR email LIKE ?
                OR department LIKE ?)
             ORDER BY student_name`,
            [search, pattern, pattern, pattern, pattern]
        );

        res.json({ success: true, students });
    } catch (error) {
        console.error("Admin Students Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load students."
        });
    }
});

// ============================================
// ADMIN: OVERDUE BOOKS
// ============================================

app.get("/api/admin/overdue", async (req, res) => {
    try {
        const [overdueBooks] = await db.execute(
            `SELECT
                bb.id AS borrow_id,
                s.student_name,
                s.student_id,
                s.email,
                s.department,
                b.id AS book_id,
                b.title AS book_title,
                bb.borrow_date,
                bb.due_date,
                GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0) AS overdue_days,
                GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0) * ? AS fine_amount
             FROM borrowed_books bb
             JOIN students s ON s.student_id = bb.student_id
             JOIN books b ON b.id = bb.book_id
             WHERE bb.return_date IS NULL
               AND bb.due_date < CURDATE()
             ORDER BY bb.due_date`,
            [FINE_PER_DAY]
        );

        res.json({ success: true, finePerDay: FINE_PER_DAY, overdueBooks });
    } catch (error) {
        console.error("Overdue Books Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load overdue books."
        });
    }
});

// ============================================
// ADMIN: VIEW UNPAID FINES AND PAYMENT STATUS
// Includes current overdue loans and returned books
// that still have an unpaid fine.
// ============================================

app.get("/api/admin/fines", async (req, res) => {
    try {
        const [fines] = await db.execute(
            `SELECT
                bb.id AS borrow_id,
                s.student_name,
                s.student_id,
                s.email,
                b.title AS book_title,
                bb.borrow_date,
                bb.due_date,
                bb.return_date,
                CASE
                    WHEN bb.return_date IS NULL
                    THEN GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0)
                    ELSE GREATEST(DATEDIFF(bb.return_date, bb.due_date), 0)
                END AS overdue_days,
                CASE
                    WHEN bb.return_date IS NULL
                    THEN GREATEST(DATEDIFF(CURDATE(), bb.due_date), 0) * ?
                    ELSE GREATEST(DATEDIFF(bb.return_date, bb.due_date), 0) * ?
                END AS fine_amount,
                bb.fine_paid,
                bb.fine_paid_date
             FROM borrowed_books bb
             JOIN students s ON s.student_id = bb.student_id
             JOIN books b ON b.id = bb.book_id
             WHERE
                (bb.return_date IS NULL AND bb.due_date < CURDATE())
                OR bb.fine_amount > 0
             ORDER BY bb.fine_paid ASC, bb.due_date`,
            [FINE_PER_DAY, FINE_PER_DAY]
        );

        res.json({ success: true, finePerDay: FINE_PER_DAY, fines });
    } catch (error) {
        console.error("Admin Fines Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to load fines."
        });
    }
});

// ============================================
// ADMIN: CONFIRM FINE PAYMENT
// ============================================

app.post("/api/admin/fines/paid", async (req, res) => {
    try {
        const { borrowId } = req.body;

        if (!borrowId) {
            return res.status(400).json({
                success: false,
                message: "Borrow ID is required."
            });
        }

        const [records] = await db.execute(
            `SELECT id, due_date, return_date, fine_amount, fine_paid
             FROM borrowed_books WHERE id = ?`,
            [borrowId]
        );

        if (records.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Borrow record was not found."
            });
        }

        const record = records[0];

        const [calculatedRows] = await db.execute(
            `SELECT
                CASE
                    WHEN ? IS NULL
                    THEN GREATEST(DATEDIFF(CURDATE(), ?), 0)
                    ELSE GREATEST(DATEDIFF(?, ?), 0)
                END AS overdue_days`,
            [
                record.return_date,
                record.due_date,
                record.return_date,
                record.due_date
            ]
        );

        const calculatedFine =
            Number(calculatedRows[0].overdue_days || 0) * FINE_PER_DAY;

        const finalFine = Math.max(
            Number(record.fine_amount || 0),
            calculatedFine
        );

        if (finalFine <= 0) {
            return res.status(400).json({
                success: false,
                message: "There is no fine to mark as paid."
            });
        }

        if (Number(record.fine_paid) === 1) {
            return res.json({
                success: true,
                message: "This fine is already marked as paid."
            });
        }

        await db.execute(
            `UPDATE borrowed_books
             SET fine_amount = ?, fine_paid = 1, fine_paid_date = NOW()
             WHERE id = ?`,
            [finalFine, borrowId]
        );

        res.json({
            success: true,
            message: `Payment confirmed. Fine of ₹${finalFine} marked as PAID.`
        });
    } catch (error) {
        console.error("Fine Payment Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Unable to update fine payment status."
        });
    }
});

// ============================================
// START SERVER
// ============================================

async function startServer() {
    try {
        const connection = await db.getConnection();
        connection.release();

        console.log("MySQL Database Connected Successfully!");

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
            console.log(`Loan period: ${LOAN_DAYS} days`);
            console.log(`Fine: ₹${FINE_PER_DAY} per overdue day`);
        });
    } catch (error) {
        console.error("MySQL Connection Failed:", error.message);
        console.error("Check MySQL is running and database settings are correct.");
    }
}

startServer();

// ============================================
// ADMIN: EDIT BOOK DETAILS
// ============================================

app.put("/api/admin/books/:id", async (req, res) => {
    try {
        const bookId = Number(req.params.id);
        const { title, author, category, content } = req.body;

        if (
            !Number.isInteger(bookId) ||
            bookId <= 0 ||
            !title?.trim() ||
            !author?.trim() ||
            !category?.trim() ||
            !content?.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please fill all book details, including content."
            });
        }

        const [result] = await db.execute(
            `UPDATE books
             SET title = ?, author = ?, category = ?, content = ?
             WHERE id = ?`,
            [
                title.trim(),
                author.trim(),
                category.trim(),
                content.trim(),
                bookId
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Book not found."
            });
        }

        res.json({
            success: true,
            message: "Book details updated successfully!"
        });
    } catch (error) {
        console.error("Edit Book Error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to update book details."
        });
    }
});


// ============================================
// ADMIN: DELETE BOOK
// ============================================

app.delete("/api/admin/books/:id", async (req, res) => {
    try {
        const bookId = Number(req.params.id);

        if (!Number.isInteger(bookId) || bookId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID."
            });
        }

        // Preserve borrowing history in the database.
        const [history] = await db.execute(
            `SELECT COUNT(*) AS total
             FROM borrowed_books
             WHERE book_id = ?`,
            [bookId]
        );

        if (Number(history[0].total) > 0) {
            return res.status(409).json({
                success: false,
                message:
                    "This book has borrowing history, so it cannot be deleted."
            });
        }

        const [result] = await db.execute(
            `DELETE FROM books WHERE id = ?`,
            [bookId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Book not found."
            });
        }

        res.json({
            success: true,
            message: "Book deleted successfully!"
        });
    } catch (error) {
        console.error("Delete Book Error:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to delete book."
        });
    }
});