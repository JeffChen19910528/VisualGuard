using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VisualGuard.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddQueryIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_IssueOccurrences_TestCaseId",
                table: "IssueOccurrences",
                column: "TestCaseId");

            migrationBuilder.CreateIndex(
                name: "IX_IssueOccurrences_TestRunId_IssueId",
                table: "IssueOccurrences",
                columns: new[] { "TestRunId", "IssueId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_IssueOccurrences_TestCaseId",
                table: "IssueOccurrences");

            migrationBuilder.DropIndex(
                name: "IX_IssueOccurrences_TestRunId_IssueId",
                table: "IssueOccurrences");
        }
    }
}
